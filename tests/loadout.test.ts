import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { loadoutChoices, loadoutMessages, runLoadout } from "../src/loadout.js";
import { ALL_COMMANDS } from "../src/commands.js";
import { buildBuffLink, prepareBuffTags } from "../src/buff.js";
import { buildPriceEmbed, buildAllVariantsEmbed } from "../src/openskin.js";
import {
  checkPattern,
  patternChoices,
  patternSource,
  withPattern,
  quickPatterns,
} from "../src/patterns.js";
import { getAllCatalogItems } from "../src/catalog.js";
import type { Env } from "../src/types.js";

test("loadout ownership, autocomplete, prices, partial data and cascade", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("PRAGMA foreign_keys=ON");
  db.exec(readFileSync("migrations/0001_loadouts.sql", "utf8"));
  db.exec(`INSERT INTO loadouts(owner_id,name) VALUES ('9','A'),('9','B');
    INSERT INTO loadout_items(loadout_id,market_name,phase,quantity)
    VALUES (1,'Knife','Ruby',3),(2,'Knife','Ruby',2),(2,'Knife','Emerald',1);`);
  db.exec(readFileSync("migrations/0002_single_loadout.sql", "utf8"));
  assert.equal(
    db.prepare("SELECT count(*) n FROM player_loadouts").get()?.n,
    1,
  );
  assert.equal(
    db.prepare("SELECT count(*) n FROM player_loadout_items").get()?.n,
    2,
  );
  const env = {
    LOADOUT_ADMIN_IDS: "101,202",
    DB: {
      batch(statements: { run: () => unknown }[]) {
        return statements.map((s) => s.run());
      },
      prepare(sql: string) {
        const stmt = db.prepare(sql);
        return {
          bind(...args: any[]) {
            return {
              all: () => ({ results: stmt.all(...args) }),
              run: () => ({ meta: stmt.run(...args) }),
            };
          },
        };
      },
    },
    CATALOG_KV: {
      get: (key: string) =>
        key.endsWith(":knives")
          ? ["Ruby", "Sapphire", "Emerald"].map((phase) => ({
              id: phase,
              rarityName: "Covert",
              rarityColor: "#eb4b4b",
              minFloat: 0,
              maxFloat: 0.08,
              paintIndex: phase === "Emerald" ? "568" : "415",
              phase,
              baseName:
                phase === "Emerald"
                  ? "★ M9 Bayonet | Gamma Doppler"
                  : "★ M9 Bayonet | Doppler",
              image: "https://example.com/" + phase,
              wears: ["Factory New"],
              stattrak: true,
            }))
          : key.endsWith(":rifles")
            ? [
                {
                  id: "ak",
                  baseName: "AK-47 | Redline",
                  wears: ["Minimal Wear", "Field-Tested"],
                  stattrak: true,
                },
                {
                  id: "ch",
                  baseName: "AK-47 | Case Hardened",
                  wears: ["Factory New", "Field-Tested"],
                  stattrak: true,
                },
              ]
            : [],
    },
  } as unknown as Env;
  const make = (
    id: string,
    action: string,
    fields: Record<string, unknown> = {},
  ) => {
    const options = Object.entries(fields).map(([name, value]) => ({
      name,
      value,
      focused: name === "query" || name === "item",
    }));
    return {
      member: { user: { id } },
      data:
        action === "public"
          ? { name: "loadout-view", options }
          : { name: "loadout", options: [{ name: action, options }] },
    };
  };
  const run = (id: string, action: string, fields = {}) =>
    runLoadout(make(id, action, fields), env);
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () => Response.json({}, { status: 503 });
  assert.equal(new Set(ALL_COMMANDS.map((c) => c.name)).size, 10);
  assert.match((await run("2", "public", { user: "1" })).content, /chưa tạo/);
  await run("1", "add", { query: "nonexistent" });
  assert.match((await run("2", "public", { user: "1" })).content, /chưa tạo/);
  const choice = async (query: string) =>
    (await loadoutChoices(make("1", "add", { query }), env))[0].value;
  const emerald = await run("1", "add", { query: "m9 emerald fn" });
  assert.ok("embeds" in emerald);
  assert.match(
    emerald.embeds[0].title,
    /Gamma Doppler \(Factory New\) — Emerald/,
  );
  assert.equal(emerald.embeds[0].thumbnail?.url, "https://example.com/Emerald");
  assert.match(emerald.embeds[0].url!, /csfloat\.com\/search.*paint_index=568/);
  assert.ok(emerald.embeds[0].description?.includes("Float: **0 – 0.08**"));
  const [first] = await loadoutChoices(make("1", "remove", { item: "" }), env);
  assert.equal(first.name, emerald.embeds[0].title);
  for (const query of [
    "ak redline ft",
    "ak redline mw",
    "ak redline st ft",
    "m9 ruby fn",
    "m9 sapphire fn",
  ]) {
    assert.match((await run("1", "add", { query })).content, /Đã thêm/);
  }
  assert.match(
    (await run("1", "add", { query: await choice("ak redline ft") })).content,
    /đã có/,
  );
  const id = String(
    db
      .prepare(
        "SELECT id FROM player_loadout_items WHERE owner_id='1' AND phase='Emerald'",
      )
      .get()?.id,
  );
  assert.match(
    (await run("1", "edit", { item: id, query: "ak redline ft" })).content,
    /đã có/,
  );
  for (const action of ["edit", "remove"])
    assert.match(
      (await run("2", action, { item: id, query: "m9 ruby fn", user: "1" }))
        .content,
      /Không tìm|chưa có/,
    );
  assert.match(
    (await run("2", "add", { query: "ak redline ft" })).content,
    /Đã thêm/,
  );
  assert.match((await run("1", "delete", { confirm: false })).content, /Chưa/);
  globalThis.fetch = async (url, init) => {
    if (String(url) === patternSource)
      return Response.json({
        "case hardened": {
          "ak-47": [
            { name: "gem_blue", ordered: true, pattern: [661, 670] },
            { name: "gem_gold", ordered: false, pattern: [784, 219] },
          ],
        },
      });
    if (String(url).includes("er-api"))
      return Response.json({ rates: { VND: 26000, CNY: 7 } });
    const { items } = JSON.parse(String(init?.body));
    return Response.json({
      results: items.map((p: any) => ({
        ...p,
        links: {
          csfloat: "https://csfloat.com/search?def_index=508&paint_index=999",
          buff:
            "https://buff.163.com/goods/" +
            (p.pattern === "Emerald" ? "43104" : p.pattern ? "43091" : "33882"),
        },
        csfloat: {
          ask: 1,
          patterns: [
            { pattern: p.pattern, ask: p.pattern === "Ruby" ? 10 : 20 },
          ],
        },
        buff: {
          ask: 1,
          patterns: [
            {
              pattern: "Ruby",
              ask: 7,
              native_currency: { code: "CNY", ask: 56 },
            },
          ],
        },
      })),
    });
  };
  const report = await run("2", "public", { user: "1" });
  assert.ok("embeds" in report);
  assert.equal(report.embeds.length, 6);
  assert.match(
    report.embeds[0].description!,
    /43104#tab=selling&tag_ids=447255&page_num=1/,
  );
  assert.ok(
    report.embeds.some((e) => e.description?.includes("tag_ids=446994")),
  );
  assert.doesNotMatch(report.content, /Giá OpenSkin/);
  assert.ok(
    report.content.startsWith("# Loadout của <@1>\n## 🍕 6 vật phẩm\n"),
  );
  assert.ok(
    (await run("1", "view")).content.startsWith(
      "Loadout của <@1> • 6 vật phẩm",
    ),
  );
  assert.equal(report.embeds[0].title, emerald.embeds[0].title);
  assert.equal(
    report.embeds[0].url,
    "https://csfloat.com/search?def_index=508&paint_index=568&category=1",
  );
  assert.equal(report.embeds[0].color, 0xeb4b4b);
  assert.ok(
    report.embeds[0].description?.includes(
      "Độ hiếm: **Covert** | Float: **0 – 0.08**",
    ),
  );
  assert.ok(
    report.embeds[0].description?.includes(
      "https://skincraft.gg/weapons/m9-bayonet/gamma-doppler-emerald",
    ),
  );
  assert.ok(report.embeds[3].description?.includes("/ak-47/redline"));
  assert.equal(report.embeds[0].thumbnail?.url, "https://example.com/Emerald");
  assert.match(report.content, /\$53\.00/);
  assert.match(report.content, /¥77\.00.*thiếu giá 2/);
  const entries = await getAllCatalogItems(env);
  const [blue] = await quickPatterns(entries, "ak blue gem ft", 1);
  const [case661] = await quickPatterns(entries, "ak case pattern 661", 1);
  assert.equal(case661.item.id, "ch");
  assert.equal(case661.pattern, "661");
  assert.doesNotMatch(report.embeds[0].description!, /Giá base/);
  assert.equal(blue.item.id, "ch");
  assert.equal(
    (await quickPatterns(entries, "ak ch 661 ft", 1))[0].pattern,
    "661",
  );
  assert.equal((await quickPatterns(entries, "ak redline #661", 1)).length, 0);
  assert.equal((await patternChoices(blue.item, "blue"))[0].value, "661");
  assert.match((await checkPattern(blue.item, "Blue Gem")).text!, /#661, #670/);
  assert.doesNotMatch((await checkPattern(blue.item, "784")).text!, /Hạng/);
  assert.ok((await checkPattern(blue.item, "1001")).error);
  assert.ok((await checkPattern(blue.item, "123")).error);
  const market = withPattern(
    { description: "price", url: "https://csfloat.com/search?paint_index=44" },
    await checkPattern(blue.item, "661"),
  );
  assert.match(market.url!, /paint_index=44&paint_seed=661/);
  assert.doesNotMatch(market.description, /chưa tính chênh lệch|cs2pattern/);
  const prices = {
    item: "AK-47 | Case Hardened (Field-Tested)",
    prices: {},
    links: {
      csfloat:
        "https://csfloat.com/search?category=3&sort_by=lowest_price&min_float=0.15&max_float=0.38&def_index=7&paint_index=44",
      buff: "https://buff.163.com/goods/33882#tab=selling&paintseed=999",
    },
  };
  const rates = { usdToCny: 7, usdToVnd: 26000, cnyToVnd: 3700 };
  const single = buildPriceEmbed(
    prices.item,
    blue.item,
    { prices, rates, csfloatAvg7d: null, buffAvg7d: null },
    "Rifles",
    661,
  );
  assert.match(single.description, /paint_seed=661/);
  assert.match(single.description, /\(USD \/ VND\) - Giá base/);
  assert.match(single.description, /\(CNY \/ VND\) - Giá base/);
  assert.match(single.description, /category=1&/);
  const summary = { prices, rates, csfloatAvg7d: null, buffAvg7d: null };
  for (const [prefix, category] of [
    ["", "1"],
    ["StatTrak™ ", "2"],
    ["Souvenir ", "3"],
    ["★ StatTrak™ ", "2"],
  ]) {
    const embed = buildPriceEmbed(
      prefix + prices.item,
      blue.item,
      summary,
      "Rifles",
      661,
    );
    const params = new URL(embed.url!).searchParams;
    assert.equal(params.get("category"), category);
    assert.equal(params.get("paint_seed"), "661");
    assert.equal(params.get("min_float"), "0.15");
  }
  for (const phase of ["Ruby", "Emerald", undefined]) {
    assert.doesNotMatch(
      buildPriceEmbed(prices.item, { ...blue.item, phase }, summary)
        .description,
      /Giá base/,
    );
  }
  assert.match(
    buildPriceEmbed(prices.item, blue.item, summary, "Rifles", undefined, true)
      .description,
    /Giá base/,
  );
  assert.match(
    single.description,
    /goods\/33882#tab=selling&paintseed=661&page_num=1/,
  );
  const rows = Array.from({ length: 5 }, () => ({
    prices,
    marketHashName: prices.item,
    wear: "Field-Tested",
    variant: "Normal",
    csfloatPhase: null,
    buffPhase: null,
  }));
  const rubyItem = { ...blue.item, phase: "Ruby" };
  const rubyPrices = {
    ...prices,
    links: { buff: "https://buff.163.com/goods/43091" },
  };
  const ruby = buildPriceEmbed("M9", rubyItem, {
    ...summary,
    prices: rubyPrices,
  });
  assert.match(ruby.description, /43091#tab=selling&tag_ids=446994&page_num=1/);
  const variants = buildAllVariantsEmbed(rubyItem, {
    rates,
    rows: ["43091", "43803", "43092"].map((id) => ({
      ...rows[0],
      prices: {
        ...prices,
        links: { buff: "https://buff.163.com/goods/" + id },
      },
    })),
  });
  const all = variants.fields.map((f) => f.value).join("\n");
  for (const tag of [446994, 447099, 2772364])
    assert.ok(all.includes("tag_ids=" + tag));
  const multi = buildAllVariantsEmbed(
    blue.item,
    { rates, rows },
    "Rifles",
    661,
  );
  assert.ok(multi.fields.every((f) => f.value.length <= 1024));
  const links = multi.fields.map((f) => f.value).join("\n");
  assert.equal(links.match(/paint_seed=661/g)?.length, 5);
  assert.equal(links.match(/paintseed=661/g)?.length, 5);
  assert.equal(links.match(/category=1&/g)?.length, 5);
  assert.equal(links.match(/Giá base/g)?.length, 10);
  assert.equal(new URL(multi.url!).searchParams.get("category"), "1");
  assert.match(market.description, /Blue Gem • Hạng 1\/2/);
  assert.match(
    (await run("3", "add", { query: "ak blue gem ft" })).content,
    /Chọn 1 seed/,
  );
  assert.match(
    (await run("3", "add", { query: "ak ch ft", pattern: "999" })).content,
    /chưa có/,
  );
  const selected = await choice("ak ch ft #661");
  assert.match((await run("3", "add", { query: selected })).content, /Đã thêm/);
  assert.match(
    (await run("3", "add", { query: "ak ch ft", pattern: "661" })).content,
    /đã có/,
  );
  assert.match(
    (await run("3", "add", { query: "ak ch ft", pattern: "670" })).content,
    /Đã thêm/,
  );
  const rare = await run("3", "public", { user: "3" });
  assert.ok("embeds" in rare && rare.embeds.length === 2);
  assert.match(rare.embeds[0].title, /#661/);
  assert.match(rare.embeds[1].description!, /Blue Gem • Hạng 2\/2/);
  assert.doesNotMatch(
    rare.embeds[1].description!,
    /chưa tính chênh lệch|cs2pattern/,
  );
  assert.match(rare.embeds[1].description!, /paint_seed=670/);
  assert.equal(rare.embeds[1].description!.match(/Giá base/g)?.length, 2);
  assert.equal(new URL(rare.embeds[1].url!).searchParams.get("category"), "1");
  assert.match(
    rare.embeds[1].description!,
    /goods\/33882#tab=selling&page_num=1&paintseed=670/,
  );
  assert.match(rare.content, /\$2\.00/);
  const custom = (
    id: string,
    fields: Record<string, unknown>,
    read = false,
  ) => ({
    user: { id },
    data: {
      name: read ? "loadout-custom" : "loadout-custom-set",
      options: Object.entries({ name: "Panda", ...fields }).map(
        ([name, value]) => ({ name, value }),
      ),
    },
  });
  for (const action of ["open", "add", "edit", "remove", "delete"]) {
    assert.match(
      (
        await runLoadout(
          custom("1", { action, query: "m9 ruby fn", confirm: true }),
          env,
        )
      ).content,
      /không có quyền/,
    );
  }
  assert.match((await runLoadout(custom("101", {}), env)).content, /Đã tạo/);
  assert.equal(
    (await runLoadout(custom("1", {}, true), env)).content,
    "# Loadout • panda\n## 🍕 0 vật phẩm",
  );
  assert.match(
    (await runLoadout(custom("202", { query: "m9 ruby fn" }), env)).content,
    /Đã thêm/,
  );
  const panda = await runLoadout(
    custom("1", { name: "panda", action: "delete", confirm: true }, true),
    env,
  );
  assert.ok("embeds" in panda && panda.embeds.length === 1);
  assert.ok(panda.embeds[0].description?.includes("/m9-bayonet/doppler-ruby"));
  assert.ok(!panda.content.includes("<@"));
  assert.ok(panda.content.startsWith("# Loadout • panda\n## 🍕 1 vật phẩm\n"));
  const pandaId = String(
    db
      .prepare(
        "SELECT id FROM player_loadout_items WHERE owner_id='custom:panda'",
      )
      .get()?.id,
  );
  assert.match(
    (
      await runLoadout(
        custom("101", {
          action: "edit",
          item: pandaId,
          query: "ak redline ft",
        }),
        env,
      )
    ).content,
    /Đã cập nhật/,
  );
  assert.match(
    (await runLoadout(custom("202", { action: "remove", item: pandaId }), env))
      .content,
    /Đã xóa/,
  );
  assert.match(
    (await runLoadout(custom("202", { action: "delete", confirm: true }), env))
      .content,
    /Đã xóa/,
  );
  assert.match(
    (await runLoadout(custom("1", {}, true), env)).content,
    /Không tìm/,
  );
  for (let n = 0; n < 94; n++)
    db.prepare(
      "INSERT INTO player_loadout_items(owner_id,market_name) VALUES ('1',?)",
    ).run("Test" + n);
  const batches = loadoutMessages(await run("2", "public", { user: "1" }));
  assert.equal(batches.length, 10);
  assert.equal(
    batches.flatMap((b) => ("embeds" in b ? b.embeds : [])).length,
    100,
  );
  assert.match((await run("1", "remove", { item: id })).content, /Đã xóa/);
  assert.match(
    (
      await run("1", "edit", {
        item: String(Number(id) + 1),
        query: "m9 emerald fn",
      })
    ).content,
    /Đã cập nhật/,
  );
  await run("1", "delete", { confirm: true });
  assert.equal(
    db
      .prepare("SELECT COUNT(*) n FROM player_loadout_items WHERE owner_id='1'")
      .get()?.n,
    0,
  );
  assert.equal(
    db
      .prepare("SELECT COUNT(*) n FROM player_loadout_items WHERE owner_id='2'")
      .get()?.n,
    1,
  );
});

test("BUFF finish filters preserve seed and never guess missing tags", async (t) => {
  const base = "https://buff.163.com/goods/";
  assert.equal(
    buildBuffLink(base + "43011", "Phase 3", 555),
    base + "43011#tab=selling&tag_ids=447197&page_num=1&paintseed=555",
  );
  assert.equal(
    buildBuffLink(base + "43091", "Black Pearl"),
    base + "43091#tab=selling&tag_ids=446993&page_num=1",
  );
  assert.equal(buildBuffLink(base + "43091", "Emerald"), undefined);
  assert.equal(buildBuffLink(base + "33882"), base + "33882");
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(
      '{"category":"unlock_style","id":12345,"name":"Phase2"}',
    );
  };
  const row = { link: base + "99999999", phase: "Phase 2" };
  await prepareBuffTags([row, row]);
  await prepareBuffTags([row]);
  assert.equal(calls, 1);
  assert.match(buildBuffLink(row.link, row.phase)!, /tag_ids=12345/);
  assert.equal(buildBuffLink(row.link, "Phase 1"), undefined);
  globalThis.fetch = async () => {
    calls++;
    return new Response(null, { status: 429 });
  };
  const missing = { link: base + "99999998", phase: "Emerald" };
  await prepareBuffTags([missing]);
  await prepareBuffTags([{ link: base + "99999997", phase: "Ruby" }]);
  assert.equal(calls, 2);
  assert.equal(buildBuffLink(missing.link, missing.phase), undefined);
  assert.match(buildBuffLink(base + "43104", "Emerald")!, /tag_ids=447255/);
});
