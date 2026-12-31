import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { loadoutChoices, loadoutMessages, runLoadout } from "../src/loadout.js";
import { ALL_COMMANDS } from "../src/commands.js";
import {
  steamInputs,
  playerNotice,
  steamPanel,
  steamModal,
  linkAction,
  steamRequest,
  steamSchema,
  steamUnique,
} from "../src/steam-bindings.js";
import { encodeFriendCode } from "../src/friendcode.js";
import { STEAM_COMMAND } from "../src/commands.js";

test("Steam branches expose one input and notify only the selected member", () => {
  assert.deepEqual(
    STEAM_COMMAND.options.map((o) => [
      o.name,
      o.type,
      o.options.map((x) => [x.name, x.type, x.required]),
    ]),
    [
      ["player", 1, [["id", 3, true]]],
      ["user", 1, [["member", 6, true]]],
      ["link", 1, [["user", 6, false]]],
      ["verify", 1, [["id", 3, true], ["name", 3, true], ["role", 3, true], ["platform", 3, false], ["liquipedia", 3, false]]],
      ["verify-list", 1, []],
    ],
  );
  const target = [{ name: "user", options: [{ name: "member", value: "22" }] }];
  const ping = steamInputs("steam", "11", target);
  assert.equal(ping.user, "22");
  assert.equal(ping.player, "");
  assert.deepEqual(ping.notice?.allowed_mentions, { parse: [], users: ["22"] });
  assert.equal(ping.notice!.content, "<@11> vừa đi stalk <@22> 👀");
  assert.equal(steamInputs("steam", "22", target).notice, undefined);
  const direct = steamInputs("steam", "11", [
    { name: "player", options: [{ name: "id", value: "berry" }] },
  ]);
  assert.equal(direct.player, "berry");
  assert.equal(direct.notice, undefined);
  for (const cmd of ["steam-bind", "steam-unbind", "steam-me"])
    assert.equal(
      steamInputs(cmd, "11", [{ name: "user", value: "22" }]).notice,
      undefined,
    );
  assert.equal(
    steamInputs("steam", "11", [{ name: "user", value: "@everyone" }]).notice,
    undefined,
  );
});
import {
  buildPriceEmbed,
  buildAllVariantsEmbed,
  buildCsfloatLink,
} from "../src/openskin.js";
import {
  checkPattern,
  patternChoices,
  patternSource,
  withPattern,
  quickPatterns,
  marketMatches,
  marketPattern,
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
                {
                  id: "awp",
                  baseName: "AWP | Dragon Lore",
                  wears: ["Factory New"],
                  souvenir: true,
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
  assert.equal(new Set(ALL_COMMANDS.map((c) => c.name)).size, 12);
  assert.ok(!ALL_COMMANDS.some((c) => /^steam-(un)?bind$/.test(c.name)));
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
          buff: "https://buff.163.com/goods/33882",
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
  const emeraldLink = new URL(report.embeds[0].url!).searchParams;
  assert.equal(emeraldLink.get("paint_index"), "568");
  assert.equal(emeraldLink.get("category"), "1");
  assert.equal(
    emeraldLink.get("market_hash_name"),
    "★ M9 Bayonet | Gamma Doppler (Factory New)",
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
  for (const limit of [1, 25]) {
    const [ak] = await marketMatches(
      entries,
      "AK case hardened FT 661 st",
      limit,
    );
    assert.deepEqual(
      [ak.item.id, ak.wear, ak.pattern, ak.variant],
      ["ch", "Field-Tested", "661", "StatTrak™"],
    );
    assert.match((await marketPattern(ak.item, ak.pattern)).text!, /Blue Gem/);
    const [awp] = await marketMatches(entries, "AWP dragon lore FN sv", limit);
    assert.deepEqual(
      [awp.item.id, awp.wear, awp.pattern, awp.variant],
      ["awp", "Factory New", "", "Souvenir"],
    );
  }
  const [short] = await marketMatches(
    entries,
    "AK-47 redline Field-Tested 7 StatTrak",
    1,
  );
  assert.equal(short.pattern, "7");
  assert.equal((await marketPattern(short.item, short.pattern)).text, "#7");
  assert.equal((await marketMatches(entries, "ak ch ft 0", 1))[0].pattern, "0");
  assert.equal((await marketMatches(entries, "ak ch ft 1001 st", 1)).length, 0);
  assert.equal(
    (await marketMatches(entries, "m9 emerald fn", 1))[0].pattern,
    "",
  );
  assert.equal(
    (await marketMatches(entries, "ak ch ft #661 st", 1))[0].pattern,
    "661",
  );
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
  const knifeName = "★ Karambit | Case Hardened (Factory New)";
  const knife = {
    ...blue.item,
    baseName: "★ Karambit | Case Hardened",
    paintIndex: "1482",
  };
  const knifePrices = {
    ...prices,
    item: knifeName,
    links: {
      csfloat:
        "https://csfloat.com/search?category=3&def_index=507&paint_index=44&min_float=0&max_float=0.07",
    },
  };
  const knifeEmbed = buildPriceEmbed(
    knifeName,
    knife,
    { prices: knifePrices, rates, csfloatAvg7d: null, buffAvg7d: null },
    "Knives",
    269,
  );
  const filters = new URL(knifeEmbed.url!).searchParams;
  assert.equal(filters.get("market_hash_name"), knifeName);
  assert.equal(filters.get("def_index"), "507");
  assert.equal(filters.get("paint_index"), "44");
  assert.equal(filters.get("paint_seed"), "269");
  assert.equal(filters.get("category"), "1");
  assert.match(knifeEmbed.description, /paint_index=44/);
  assert.match(
    buildCsfloatLink(undefined, "1482", knifeName)!,
    /paint_index=44/,
  );
  assert.match(
    buildCsfloatLink(
      knifePrices.links.csfloat,
      "618",
      "★ Butterfly Knife | Doppler (Factory New)",
      "Phase 2",
    )!,
    /paint_index=618/,
  );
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
  const multi = buildAllVariantsEmbed(
    blue.item,
    { rates, rows },
    "Rifles",
    661,
  );
  const knifeMulti = buildAllVariantsEmbed(
    knife,
    {
      rates,
      rows: rows.map((r) => ({
        ...r,
        marketHashName: knifeName,
        prices: knifePrices,
      })),
    },
    "Knives",
    269,
  );
  const knifeFields = knifeMulti.fields.map((f) => f.value).join("\n");
  assert.equal(knifeFields.match(/paint_index=44/g)?.length, 5);
  assert.equal(knifeFields.match(/paint_seed=269/g)?.length, 5);
  assert.equal(knifeFields.match(/market_hash_name=/g)?.length, 5);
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

test("Steam profiles, self-service, admin permissions and D1 initialization", async (t) => {
  const db = new DatabaseSync(":memory:");
  const original = globalThis.fetch;
  t.after(() => {
    db.close();
    globalThis.fetch = original;
  });
  const id = "76561198012345678";
  const other = "76561198012345679";
  const env = {
    STEAM_API_KEY: "test",
    LOADOUT_ADMIN_IDS: "101, 202",
    DB: {
      prepare(sql: string) {
        const stmt = db.prepare(sql);
        return {
          run: () => stmt.run(),
          bind(...args: string[]) {
            return {
              first: () => stmt.get(...args),
              run: () => ({ meta: stmt.run(...args) }),
            };
          },
        };
      },
    },
  } as unknown as Env;
  const migration = readFileSync("migrations/0003_steam_bindings.sql", "utf8");
  assert.equal(migration.trim().replaceAll("\r", ""), steamSchema);
  assert.equal(readFileSync("migrations/0004_unique_steam.sql", "utf8").trim(), steamUnique);
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    if (u.pathname.includes("ResolveVanityURL"))
      return Response.json({
        response:
          u.searchParams.get("vanityurl") === "berry"
            ? { success: 1, steamid: id }
            : { success: 42 },
      });
    const steamid = u.searchParams.get("steamids");
    return Response.json({
      response: {
        players: steamid === id || steamid === other ? [{ steamid }] : [],
      },
    });
  };
  const run = (actor: string, command: string, player = "", target = "") =>
    steamRequest(env, command, actor, player, target);
  assert.deepEqual(await run("1", "steam", id), { steam64Id: id });
  assert.deepEqual(
    await run("1", "steam", "https://steamcommunity.com/id/berry"),
    { steam64Id: id },
  );
  assert.match((await run("1", "steam-me")).content, /chưa liên kết/);
  db.exec(migration);
  assert.match(
    (await run("1", "steam-bind", "76561198000000000")).content,
    /Chưa xác nhận/,
  );
  assert.match((await run("1", "steam-bind", "berry")).content, /Đã liên kết/);
  for (const player of [id, "berry", encodeFriendCode(id), "https://steamcommunity.com/id/berry"]) {
    const resolved = await run("2", "steam", player);
    assert.deepEqual(await playerNotice(env, "2", resolved.steam64Id), {
      content: "<@2> vừa đi stalk <@1> 👀", allowed_mentions: {parse: [], users: ["1"]},
    });
  }
  assert.equal(await playerNotice(env, "1", id), undefined);
  assert.equal(await playerNotice(env, "2", other), undefined);
  assert.throws(() => db.prepare("INSERT INTO steam_bindings VALUES ('3',?,'3')").run(id), /UNIQUE/);
  for (const player of [id, "berry", encodeFriendCode(id), "https://steamcommunity.com/profiles/"+id]) {
    assert.match((await run("2", "steam-bind", player)).content, /Discord khác/);
  }
  assert.match((await run("101", "steam-bind", id, "2")).content, /Discord khác/);
  assert.match((await run("1", "steam-bind", other)).content, /Đã có/);
  assert.deepEqual(await run("1", "steam-me"), { steam64Id: id });
  assert.deepEqual(await run("2", "steam", "", "1"), { steam64Id: id });
  assert.match((await run("2", "steam", other, "1")).content, /Chọn một/);
  assert.match((await run("2", "steam-unbind", "", "1")).content, /Chỉ admin/);
  assert.match((await run("2", "steam-bind", id, "3")).content, /Chỉ admin/);
  assert.match((await run("1", "steam-unbind")).content, /Đã gỡ/);
  assert.match((await run("1", "steam-unbind")).content, /chưa tự/);
  assert.match(
    (await run("101", "steam-bind", encodeFriendCode(id), "1")).content,
    /Đã liên kết/,
  );
  assert.match((await run("1", "steam-unbind")).content, /chưa tự/);
  assert.deepEqual(await run("1", "steam-me"), { steam64Id: id });
  assert.match((await run("202", "steam-unbind", "", "1")).content, /Đã gỡ/);
  assert.match(
    (await run("202", "steam-unbind", "", "1")).content,
    /chưa liên kết/,
  );
  assert.match((await run("101", "steam-bind", other)).content, /Đã liên kết/);
  assert.deepEqual(await run("101", "steam-me"), { steam64Id: other });
  assert.match((await run("101", "steam-unbind")).content, /Đã gỡ/);
  const button = (result: Awaited<ReturnType<typeof steamPanel>>) =>
    result.components[0]?.components[0];
  const panelEnv = {...env,GC_STEAM_ID:"76561197960265999"};
  assert.match((await steamPanel(panelEnv,"1","1")).content,/Với tài khoản chưa kết bạn, bot sẽ lấy dữ liệu từ Leetify/);
  const open = button(await steamPanel(env, "1", "1"))!;
  assert.equal(open.style, 3);
  assert.equal(linkAction(env, "2", open.custom_id), undefined);
  assert.equal(linkAction(env, "1", open.custom_id)?.action, "open");
  const modal = steamModal("1", "1");
  assert.ok(modal.components[0].label.length <= 45);
  assert.equal(linkAction(env, "1", modal.custom_id)?.action, "save");
  const saved = button(await steamPanel(env, "1", "1", "save", "berry"))!;
  assert.equal(saved.style, 4);
  assert.match((await steamPanel(panelEnv,"1","1")).content,/Leetify/);
  assert.equal(linkAction(env, "1", saved.custom_id)?.expected, id);
  assert.equal(button(await steamPanel(env, "2", "1")), undefined);
  assert.equal(
    button(await steamPanel(env, "1", "1", "remove", "", other))?.style,
    4,
  );
  assert.equal(
    button(await steamPanel(env, "1", "1", "remove", "", id))?.style,
    3,
  );
  assert.equal(button(await steamPanel(env, "101", "1", "save", id))?.style, 4);
  assert.equal(button(await steamPanel(env, "1", "1")), undefined);
  assert.equal(
    button(await steamPanel(env, "202", "1", "remove", "", id))?.style,
    3,
  );
  const race = await Promise.all([run("1","steam-bind",id),run("2","steam-bind",encodeFriendCode(id))]);
  assert.equal(race.filter(r => r.content?.includes("Đã liên kết")).length, 1);
  assert.equal(race.filter(r => r.content?.includes("Discord khác")).length, 1);
  db.exec("DROP INDEX steam_bindings_unique_steam64");
  db.prepare("INSERT INTO steam_bindings VALUES ('3',?,'3')").run(id);
  const legacy = {...env, DB: {...env.DB} as D1Database};
  assert.equal(await playerNotice(legacy,"4",id), undefined);
  assert.match((await steamRequest(legacy,"steam-bind","4",encodeFriendCode(id),"") as any).content, /Discord khác/);
  assert.equal(db.prepare("SELECT count(*) n FROM steam_bindings WHERE steam64_id=?").get(id)?.n,2);
});

import { bin, num, packet, premier, query, fetchLivePremier } from "../src/rank.js";
import { gzipSync } from "node:zlib";

test("Premier matches account and rank type only", async () => {
  const entry = (id: number, type: number, score: number) =>
    bin(2, Buffer.concat([num(1, id), bin(20, Buffer.concat([num(6,type), num(2,score)]))]));
  assert.equal(premier(entry(14,11,22000), 15), undefined);
  assert.equal(premier(entry(15,6,18), 15), null);
  assert.equal(premier(entry(15,11,0), 15), null);
  assert.equal(premier(Buffer.concat([entry(14,11,20000),entry(15,11,15432)]), 15), 15432);
  assert.equal(premier(join(entry(15,6,12),entry(15,11,15432)),15),15432);
  const nested = bin(7,join(num(1,15),num(6,11),num(2,15432)));
  assert.equal(premier(bin(2,nested),15),15432);
  assert.equal(premier(bin(2,join(num(1,14),nested)),15),undefined);
  assert.equal(await fetchLivePremier("76561197960265743", {} as any), null);
  assert.ok(!ALL_COMMANDS.some(c => String(c.name) === "rank"));
});

test("Steam CM login, game, welcome, profile and cleanup", async () => {
  const ws = new EventTarget();
  const sent: number[] = [];
  let closed = false;
  const emit = (data: Uint8Array) => ws.dispatchEvent(new MessageEvent("message", {data}));
  const empty = new Uint8Array();
  const gc = (type: number, data: Uint8Array) => emit(packet(5453,empty,Buffer.concat([
    num(1,730),num(2,type | 0x80000000),bin(3,packet(type,empty,data))
  ])));
  const result = query(Object.assign(ws,{
    accept(){}, close(){closed=true;},
    send(data: Uint8Array) {
      const type = Buffer.from(data).readUInt32LE() & 0x7fffffff;
      sent.push(type);
      if (type === 5514) {
        // Legacy EMsg 798 and a protobuf logon response in one compressed Multi.
        const legacy = Buffer.alloc(48, 0xff);
        legacy.writeUInt32LE(798);
        const frames = [legacy, packet(751,num(2,34),num(1,1))];
        const multi = Buffer.concat(frames.flatMap(frame => {
          const len = Buffer.alloc(4);
          len.writeUInt32LE(frame.length);
          return [len, frame];
        }));
        emit(packet(1,empty,Buffer.concat([num(1,multi.length),bin(2,gzipSync(multi))])));
      }
      if (type === 5452 && sent.length === 4) {
        emit(packet(5453,empty,Buffer.concat([num(1,730),num(2,42),bin(3,empty)])));
        gc(4004,empty);
      }
      if (type === 5452 && sent.length === 5)
        gc(9128,bin(2,Buffer.concat([num(1,15),bin(20,Buffer.concat([num(6,11),num(2,15432)]))])));
    }
  }) as any, "fake", 76561197960265729n,"76561197960265743");
  assert.deepEqual(await result, {rating:15432, isFriend:false});
  assert.deepEqual(sent,[9805,5514,742,5452,5452]);
  assert.ok(closed);
});

import { buildSteamEmbed, lookupSteamPlayer } from "../src/steam.js";
import { formatPremierRating } from "../src/premier.js";

test("Premier keeps all digits in compact pairs after the matching double slash", () => {
  for (let rating = 1; rating <= 50000; rating++) {
    const tier = Math.min(6, Math.floor(rating / 5000));
    const expected = [`brs${tier}_slash`, ...String(rating).match(/\d{1,2}/g)!.map(pair => `brd${tier}_${pair}`)];
    const rendered = formatPremierRating(rating);
    const names: string[] = [];
    const leftover = rendered.replace(/<:(\w+):\d{17,20}>/g, (_, name) => {
      names.push(name);
      return "";
    });
    assert.equal(leftover, "");
    assert.deepEqual(names, expected);
  }
});

test("Steam Premier prefers live GC, then Leetify, then Unknown", async () => {
  const profile = await lookupSteamPlayer("76561197960265743", {} as any);
  const line = () => buildSteamEmbed(profile).fields.flatMap(f => f.value.split("\n")).filter(s => s.includes("Premier:"));
  const missing = ["• Premier: Unknown (chưa đăng kí hoặc private Leetify)"];
  assert.deepEqual(line(), missing);
  profile.leetify = { ranks: { premier: null } };
  assert.deepEqual(line(), missing);
  profile.leetify = { ranks: { premier: 12345 } };
  assert.deepEqual(line(), [`• Premier: **${formatPremierRating(12345)}** (Leetify)`]);
  profile.livePremier = 15432;
  assert.deepEqual(line(), [`• Premier: **${formatPremierRating(15432)}** (live)`]);
  profile.leetify = null;
  assert.deepEqual(line(), [`• Premier: **${formatPremierRating(15432)}** (live)`]);
});

test("Steam friendship subtext follows commendations and remains visible without them", async () => {
  const profile = await lookupSteamPlayer("76561197960265743", {} as any);
  const hint = "-# Để tra rank Premier theo thời gian thực, vui lòng kết bạn Steam với tài khoản [này](https://steamcommunity.com/profiles/76561197960265999). Với tài khoản chưa kết bạn, bot sẽ lấy dữ liệu từ Leetify.";
  const lines = () => buildSteamEmbed(profile,"76561197960265999").fields.find(f => f.value.includes("Premier:"))!.value.split("\n");
  assert.equal(lines().at(-1), hint);
  profile.gc = { commendations: { friendly: 3, leader: 5, teaching: 7 } };
  const cs2 = lines();
  assert.equal(cs2.at(-3), "• Commendations");
  assert.match(cs2.at(-2)!, /\*\*3\*\*.*\*\*5\*\*.*\*\*7\*\*/);
  assert.equal(cs2.at(-1), hint);
  profile.gcFriend = true;
  profile.leetify = {ranks:{premier:10000}};
  assert.equal(lines().at(-1), hint);
  profile.livePremier = 14000;
  assert.ok(!lines().includes(hint));
  profile.gcFriend = false;
  assert.equal(lines().at(-1), hint);
});

test("Consecutive Steam lookups each start GC before Leetify despite the old global cooldown", async t => {
  const calls: string[] = [];
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async url => {
    const host = new URL(String(url)).hostname;
    calls.push(host);
    if (host === "api.steampowered.com") return Response.json({ response: { serverlist: [] } });
    return Response.json({ ranks: { premier: 12345 } });
  };
  const claims = { sub: "76561197960265743", aud: ["client"], exp: 4102444800 };
  const env = {
    STEAM_REFRESH_TOKEN: "test." + btoa(JSON.stringify(claims)) + ".test",
    LEETIFY_API_KEY: "test",
    CATALOG_KV: { get: async () => String(Date.now() + 30000) },
  } as any;
  for (const id of ["76561197960265743", "76561197960265744", "76561197960265744"]) {
    const profile = await lookupSteamPlayer(id, env);
    assert.deepEqual(calls.splice(0), ["api.steampowered.com", "api-public.cs-prod.leetify.com"]);
    assert.ok(buildSteamEmbed(profile).fields.some(f => f.value.includes(`Premier: **${formatPremierRating(12345)}** (Leetify)`)));
  }
});

import { checkExpiry, currentSession, renew, renewalAction, requiresLogin, sessionClaims } from "../src/steam-renew.js";

test("Steam renewal is owner-only, deduplicated, encrypted and bound to the lookup account", async t => {
  const owner = "101";
  const friend = "202";
  assert.equal(renewalAction(friend, "gcqr:open", owner), null);
  assert.equal(renewalAction(owner, "gcqr:open", owner), "open");
  assert.equal(requiresLogin(27), true);
  assert.equal(requiresLogin(26), true);
  assert.equal(requiresLogin(50), false);
  assert.equal(requiresLogin(3), false);
  const db = new DatabaseSync(":memory:");
  const original = globalThis.fetch;
  t.after(() => { db.close(); globalThis.fetch = original; });
  const make = (sub: string, seconds: number) => "test." + btoa(JSON.stringify({
    sub, aud:["client"], exp:Math.floor(Date.now()/1000) + seconds
  })) + ".test";
  const account = "76561197960265999";
  const env = {
    GC_DISCORD_OWNER_ID: owner, GC_STEAM_ID: account,
    STEAM_SESSION_KEY: btoa("1".repeat(32)), DISCORD_BOT_TOKEN: "test",
    STEAM_REFRESH_TOKEN: make(account, 3600), DISCORD_APPLICATION_ID:"123",
    DB: {
      prepare(sql: string) {
        const stmt = db.prepare(sql);
        let args: any[] = [];
        return {
          bind(...params: any[]) { args = params; return this; },
          first() { return stmt.get(...args); },
          run() { return {meta: stmt.run(...args)}; }
        };
      },
      batch(statements: any[]) { return statements.map(s=>s.run()); }
    }
  } as unknown as Env;
  let messages = 0;
  let check = "";
  let edits = 0;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/users/@me/channels")) {
      assert.deepEqual(JSON.parse(String(init?.body)), {recipient_id:owner});
      return Response.json({id:"private"});
    }
    if (String(url).endsWith("/channels/private/messages")) {
      messages++;
      return Response.json({id:"message"});
    }
    assert.ok(String(url).endsWith("/webhooks/123/token/messages/@original"));
    edits++;
    const body = JSON.parse(String((init?.body as FormData).get("payload_json")));
    if (body.attachments.length) check = body.components[0].components[0].custom_id;
    return Response.json({});
  };
  await checkExpiry(env);
  await checkExpiry(env);
  assert.equal(messages, 1);
  env.STEAM_REFRESH_TOKEN = make(account, -1);
  assert.equal(sessionClaims(env.STEAM_REFRESH_TOKEN), null);
  await checkExpiry(env);
  assert.equal(messages, 2);
  let next = make("76561197960265743", 90000);
  const steam = {
    async beginQR() { return { image: new Blob(["qr"]), poll: "private-poll" }; },
    async pollQR(poll: string) { assert.equal(poll, "private-poll"); return next; }
  };
  const click = (actor: string, id: string) => renew(env,actor,id,"token",steam);
  await click(friend,"gcqr:open");
  assert.equal(edits,0);
  await click(owner,"gcqr:open");
  assert.ok(check.startsWith("gcqr:check:"));
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM steam_renewal").all()).includes("private-poll"));
  await click(friend,check);
  assert.equal(edits,1);
  await click(owner,check);
  assert.equal(await currentSession(env),env.STEAM_REFRESH_TOKEN);
  await click(owner,"gcqr:open");
  next = make(account,90000);
  await click(owner,check);
  assert.equal(await currentSession(env),next);
  const records = db.prepare("SELECT * FROM steam_renewal").all();
  assert.equal(records.length,1);
  assert.equal(records[0].name,"active");
  assert.notEqual(records[0].value,next);
  await checkExpiry(env);
  assert.equal(messages,2);
});

import { fields, fixed, join, unpack, view } from "../src/steam-cm.js";
const steamAccount = "76561197960265999";

test("Steam accepts only current incoming invites and waits before asking GC", async () => {
  const base = 76561197960265728n;
  const owner = BigInt(steamAccount);
  const empty = new Uint8Array();
  const friend = (peer: bigint, relation: number) => bin(2,join(fixed(1,peer),num(2,relation)));
  const invite = base + 42n;
  const snapshot = packet(767,empty,join(num(1,0),
    friend(invite,2), friend(invite,2), friend(base+43n,2), friend(owner,2),
    friend(123n,2), friend(base+44n,2),
    ...[0,1,3,4,5,6,7].map(r => friend(base+BigInt(100+r),r))));
  const withdrawn = packet(767,empty,join(num(1,1),friend(base+44n,0)));
  const frame = (data: Uint8Array) => {
    const size = new Uint8Array(4);
    view(size).setUint32(0,data.length,true);
    return join(size,data);
  };
  const multi = packet(1,empty,bin(2,join(frame(snapshot),frame(withdrawn))));
  for (const target of [null, invite.toString(),(base+103n).toString(),(base+104n).toString()]) {
    const ws = new EventTarget();
    const log: (number|bigint)[] = [];
    const emit = (data: Uint8Array) => ws.dispatchEvent(new MessageEvent("message",{data}));
    const gc = (type:number, body:Uint8Array) => emit(packet(5453,empty,join(
      num(1,730),num(2,type|0x80000000),bin(3,packet(type,empty,body)))));
    const result = await query(Object.assign(ws,{
      accept(){}, close(){},
      send(data: Uint8Array) {
        const msg = unpack(data);
        if (msg.type === 5514) {
          emit(packet(751,num(2,34),num(1,1)));
          if (target) gc(4004,empty);
          emit(multi);
        }
        if (msg.type === 742) log.push(742);
        if (msg.type === 791) {
          const peer = view(fields(msg.body).raw[1]).getBigUint64(0,true);
          log.push(peer);
          queueMicrotask(() => {
            log.push(792);
            emit(packet(792,fixed(11,peer),join(num(1,1),fixed(2,peer))));
          });
        }
        if (msg.type === 5452) {
          log.push(5452);
          gc(9128, bin(2,join(num(1,Number(BigInt(target!) - base)),bin(20,join(num(6,11),num(2,15432))))));
        }
      }
    }) as any,"fake",owner,target,undefined,steamAccount);
    assert.deepEqual(result,target ? {rating:15432,isFriend:target !== (base+104n).toString()} : null);
    assert.deepEqual(log, target === null ? [invite,base+43n,792,792] :
      target === invite.toString() ? [742,invite,792,5452] : [742,5452]);
  }
});

import { traderMessages, traderRows } from "../src/trader.js";
import { GUIDES } from "../src/guides.js";

test("Trader CSV handles quoted notes, optional contacts and safe links", () => {
  const csv = 'Tên,FB UID,Link check legit CD,Note,Steam,Steam 5\r\n' +
    'Test,123456,https://facebook.com/groups/test,"A, ""B""\nC",https://steamcommunity.com/id/test,https://steamcommunity.com/id/fifth\r\n' +
    'Second,234567,https://facebook.com.invalid/link,facebook.com/654321,https://evil.example/,\nMissing,,,,,';
  const entries = traderRows(csv);
  assert.equal(entries.length,2);
  assert.equal(entries[0].split("\n")[0], '### Test • [facebook.com/123456](https://facebook.com/123456) • A, "B" C');
  assert.match(entries[0], /\n\[Check legit\].*Steam 5/);
  assert.ok(entries[1].endsWith(" • [facebook.com/654321](https://facebook.com/654321)"));
  assert.deepEqual(traderRows("Tên,FB UID\nTest,123456"), ["### Test • [facebook.com/123456](https://facebook.com/123456)"]);
  assert.doesNotMatch(entries[1], /invalid|evil/);
  assert.throws(() => traderRows("<html>Sign in</html>"));
  assert.equal(ALL_COMMANDS.filter(c=>c.name==="trader").length,1);
  assert.equal(Object.values(GUIDES).filter(g=>g.chunks.join("").includes("/trader")).length,4);
  assert.doesNotMatch(JSON.stringify(GUIDES), /facebook\.com\/\d+|facebook\.com\/groups\/\d+\/user\/\d+/i);
});

test("Trader messages split safely, cache and flag stale data when Sheets fails", async t => {
  const fetchOriginal = globalThis.fetch;
  t.after(()=>{globalThis.fetch=fetchOriginal;});
  let saved:any = null, calls = 0;
  const env={TRADER_SHEET_ID:"test",GC_DISCORD_OWNER_ID:"101",CATALOG_KV:{
    get:async()=>saved, put:async(_key:string,value:string)=>{saved=JSON.parse(value);}
  }} as unknown as Env;
  const data="Tên,FB UID,Note\n"+Array.from({length:100},(_,i)=>"Test,"+(100000+i)+",@everyone").join("\n");
  globalThis.fetch=async()=>{calls++;return new Response(data,{headers:{"Content-Type":"text/csv"}})};
  const messages=await traderMessages(env);
  assert.ok(messages.length>1);
  for(const msg of messages){
    assert.deepEqual(msg.allowed_mentions.parse,[]);
    assert.ok("embeds" in msg && msg.embeds[0].description.length<=4096);
    const description = msg.embeds[0].description;
    assert.ok(description.startsWith("# Danh sách trader\n-# Trường hợp có nhu cầu bổ sung, đóng góp vui lòng liên hệ <@101>.\n### Test • "));
    assert.doesNotMatch(description, /\n\n### /);
    assert.doesNotMatch(description, /Bấm vào tên|100 người/);
    assert.match(description, /\*\*Trader Chợ dời CS • đồng bộ lần cuối <t:\d+:R> • <t:\d+:f>\*\*$/);
  }
  saved.at -= 120000;
  const cached = await traderMessages(env);
  assert.ok(JSON.stringify(cached).includes(`<t:${Math.floor(saved.at / 1000)}:R>`));
  assert.equal(calls,1);
  const fallback = await traderMessages({...env,GC_DISCORD_OWNER_ID:undefined});
  assert.match(JSON.stringify(fallback), /liên hệ @hilngberry/);
  saved.at-=310000;
  globalThis.fetch=async()=>new Response("failed",{status:503});
  assert.match(JSON.stringify(await traderMessages(env)),/đang dùng bản lưu/);
  saved=null;
  assert.match(JSON.stringify(await traderMessages(env)),/Chưa tải được/);
});

test("Linked Steam panel hides the hint when Steam confirms friendship and GC returns Premier", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const id = "76561197960265743";
  const owner = "76561197960265999";
  const claims = { sub: owner, aud: ["client"], exp: Math.floor(Date.now()/1000) + 3600 };
  const env = {
    GC_STEAM_ID: owner, STEAM_REFRESH_TOKEN: "test." + btoa(JSON.stringify(claims)) + ".test",
    DB: { prepare: () => ({run: async () => ({}), bind: () => ({first: async () => ({steam64_id:id, bound_by:"1"})})}) }
  } as unknown as Env;
  const ws = new EventTarget();
  const emit = (data: Uint8Array) => ws.dispatchEvent(new MessageEvent("message", {data}));
  const empty = new Uint8Array();
  const gc = (type:number, body:Uint8Array) => emit(packet(5453,empty,join(
    num(1,730),num(2,type|0x80000000),bin(3,packet(type,empty,body)))));
  Object.assign(ws, {
    accept(){}, close(){},
    send(data: Uint8Array) {
      const {type}=unpack(data);
      if(type===5514){
        emit(packet(751,num(2,1),num(1,1)));
        emit(packet(767,empty,bin(2,join(fixed(1,BigInt(id)),num(2,3)))));
        gc(4004,empty);
      }
      if(type===5452) gc(9128,bin(2,join(num(1,15),bin(20,join(num(6,11),num(2,15432))))));
    }
  });
  globalThis.fetch = async url => String(url).includes("ISteamDirectory")
    ? Response.json({response:{serverlist:[{endpoint:"test.steamserver.net:443"}]}})
    : Object.assign(new Response(),{webSocket:ws});
  const panel = await steamPanel(env,"1","1");
  assert.match(panel.content,/đã liên kết Steam/);
  assert.doesNotMatch(panel.content,/kết bạn Steam|Leetify/);
});

test("Steam links the name inline and badges only the configured profile", async () => {
  const id = "76561197960265743";
  const other = "76561197960265999";
  const result = await lookupSteamPlayer(id, {} as Env);
  const url = "https://steamcommunity.com/id/example/";
  result.summary = { steamid: id, personaname: "[cs] a_b", profileurl: url };
  const normal = buildSteamEmbed(result, id, other);
  assert.ok(!("title" in normal) && !("url" in normal));
  const heading = `### <:steam:1588010620425605312> **[\\[CS\\] A\\_B](${url})**`;
  assert.equal(normal.description.split("\n")[0], heading);
  assert.doesNotMatch(buildSteamEmbed(result).description, /Bot owner|steam_owner_gold/);
  const owner = buildSteamEmbed(result, other, id);
  assert.equal(owner.description.split("\n")[0], heading + " • Bot owner <:steam_owner_gold:1587942401744441508>");
  result.summary = null;
  assert.ok(buildSteamEmbed(result).description.includes(`[${id}](https://steamcommunity.com/profiles/${id})`));
});

test("Steam shows FACEIT first only for a linked player, even without stats", async () => {
  const id = "76561197960265743";
  const result = await lookupSteamPlayer(id, {} as Env);
  const links = () => buildSteamEmbed(result).description.split("\n")[1];
  const base = [
    `<:csstats_gg:1588012983542612131> [CSStats.gg](https://csstats.gg/player/${id})`,
    `<:leetify:1584448781867548763> [Leetify](https://leetify.com/app/profile/${id})`,
    `<:csrep:1588020541305004093> [CSRep (csteam)](https://csrep.gg/player/${id})`,
    `<:csst_at:1588012980547887275> [csst.at (.rip)](https://csst.at/profile/${id})`,
    `<:cstracker:1588011289500717086> [cstracker](https://cstracker.gg/players/${id})`,
  ].join(" • ");
  assert.equal(links(), base);
  result.faceit = { player: { player_id: "test", nickname: "Berry" }, stats: null };
  assert.equal(links(), `<:faceit:1584448779099312170> [FACEIT](https://www.faceit.com/en/players/Berry) • ${base}`);
  result.faceit.player.faceit_url = "https://www.faceit.com/{lang}/players/Custom";
  assert.equal(links(), `<:faceit:1584448779099312170> [FACEIT](https://www.faceit.com/en/players/Custom) • ${base}`);
});

test("Steam profile formats playtime, dates, bans and the CSTracker disclaimer", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const id = "76561197960265743";
  for (const [minutes, label] of [[null,"đã ẩn"],[0,"đã ẩn"],[15,"dưới 1 giờ"],[120,"2 giờ"]] as const) {
    globalThis.fetch = async url => String(url).includes("GetOwnedGames")
      ? Response.json({response:{games:[{appid:730,playtime_forever:minutes}]}})
      : new Response(null,{status:503});
    const result = await lookupSteamPlayer(id, {STEAM_API_KEY:"test"} as Env);
    result.summary = {steamid:id,personaname:"Test",profileurl:"",timecreated: Date.UTC(2020,1,9)/1000};
    result.bans = {VACBanned:false,NumberOfVACBans:0,NumberOfGameBans:0,DaysSinceLastBan:0,EconomyBan:"none",CommunityBanned:false};
    const fields = () => {
      const embed = buildSteamEmbed(result);
      return [embed.description, ...embed.fields.map(f => f.value)].join("\n");
    };
    assert.ok(fields().includes(`Giờ chơi CS2: **${label}**`));
    assert.ok(fields().includes("09/02/2020"));
    assert.ok(fields().includes("✅Không có ban"));
    assert.doesNotMatch(fields(),/Trust Factor/);
    const trackerHeading = `<:cstracker:1588011289500717086> [**CSTracker**](https://cstracker.gg/players/${id})`;
    assert.ok(fields().includes(trackerHeading));
    result.bans.NumberOfVACBans = 1;
    result.bans.DaysSinceLastBan = 7;
    result.cstracker = {trust_rating:{score:0}};
    assert.ok(fields().includes(trackerHeading));
    assert.match(fields(),/❌Có ban.*VAC \(1\).*7 ngày trước/);
    assert.match(fields(),/Trust Score: \*\*0%\*\*\n-# Đây là điểm tin cậy.*Trust Factor/);
    result.bans = null;
    assert.match(fields(),/Trạng thái: Không rõ/);
  }
});

import { verification, verificationSchema, verifyAction } from "../src/steam-verify.js";

test("Steam verification is private, admin-only and keyed by resolved Steam64", async t => {
  const db = new DatabaseSync(":memory:");
  assert.equal(verificationSchema, readFileSync("migrations/0005_steam_verifications.sql", "utf8").replaceAll("\r","").trim());
  const original = globalThis.fetch;
  t.after(() => { db.close(); globalThis.fetch = original; });
  const env = {
    STEAM_API_KEY: "test", LOADOUT_ADMIN_IDS: "101, 202",
    DB: { prepare(sql: string) {
      const stmt = db.prepare(sql);
      return { run: () => stmt.run(), all: () => ({results:stmt.all()}), bind(...args: any[]) { return {
        first: () => stmt.get(...args), all: () => ({results: stmt.all(...args)}),
        run: () => ({meta: stmt.run(...args)}),
      }; } };
    } },
  } as unknown as Env;
  const id = "76561197960265743";
  const profile = await lookupSteamPlayer(id, {} as Env);
  globalThis.fetch = async url => Response.json({response: String(url).includes("ResolveVanityURL")
    ? {success:1,steamid:id} : {players:[{steamid:id}]}});
  const run = async (type:number, action:string, fields = {}, actor="101") => {
    const response = await verifyAction(env, actor, type, action, fields);
    if (response.type !== 9) assert.equal((response.data as any).flags, 64);
    return response.data as any;
  };
  const create = {id:"berry", name:"ABC Gaming",role:"Content creator",platform:"tt yt"};
  assert.match((await run(2,"verify-list")).content,/Chưa có/);
  assert.match((await run(2,"verify",create,"99")).content,/Chỉ admin/);
  assert.match((await run(2,"verify-list",{},"99")).content,/Chỉ admin/);
  assert.match((await run(2,"verify",{...create,role:"VIP"})).content,/Chỉ Content/);
  const form = await run(2,"verify",create);
  assert.deepEqual(form.components.map((c:any)=>c.component.custom_id),["name","tt","yt"]);
  const values = {name:create.name,tt:"@test",yt:"gaming"};
  assert.match((await run(5,form.custom_id,values,"202")).content,/không hợp lệ/);
  assert.match((await run(5,form.custom_id,{...values,yt:"https://bad"})).content,/username/);
  await run(5,form.custom_id,values);
  const display = async () => buildSteamEmbed(profile, undefined, undefined, await verification(env,id)).description;
  assert.match(await display(),/ABC GAMING.*Content creator.*steam_blue/);
  assert.match(await display(),/tiktok.com\/@test/);
  assert.match(await display(),/youtube.com\/@gaming/);
  assert.match((await run(2,"verify",{id:encodeFriendCode(id),name:"B",role:"Pro"})).content,/đã có tích/);
  const list = () => run(2,"verify-list");
  const [edit,del] = (await list()).components[0].components;
  const confirm = (await run(3,del.custom_id)).components[0].components[0].custom_id;
  const buttons = (await run(3, edit.custom_id)).components[0].components;
  const creator = await run(3,buttons[2].custom_id);
  assert.equal(creator.components[1].component.value,"test");
  await run(5,creator.custom_id,{...values,fb:"123",tw:"stream"});
  assert.match(await display(),/profile.php\?id=123/);
  assert.match(await display(),/twitch.tv\/stream/);
  assert.match((await run(3,confirm)).content,/đã thay đổi/);
  const editAgain = (await list()).components[0].components[0];
  const vip = (await run(3,editAgain.custom_id)).components[0].components[3];
  await run(5,(await run(3,vip.custom_id)).custom_id,{name:"VIP Test"});
  assert.match(await display(),/VIP TEST.*steam_orange/);
  assert.doesNotMatch(await display(),/social_/);
  const remove = (await list()).components[0].components[1];
  await run(3,(await run(3,remove.custom_id)).components[0].components[0].custom_id);
  assert.doesNotMatch(await display(),/steam_orange/);
  const pro = {id,name:"ABC",role:"Pro",liquipedia:"Different_Name"};
  assert.match((await run(2,"verify",{...pro,role:"VIP"})).content,/Chỉ Pro/);
  assert.match((await run(2,"verify",{...pro,liquipedia:"https://example.com"})).content,/Không nhập URL/);
  await run(2,"verify",pro);
  const manual = (await display()).split("\n")[0];
  assert.ok(manual.endsWith(" • Pro <:steam_blue:1587948039153258558> • [Liquipedia](https://liquipedia.net/counterstrike/Different_Name)"));
  profile.pro = {nickname:"ABC",team:"X",liquipedia:"https://liquipedia.net/counterstrike/Auto"};
  assert.ok((await display()).split("\n")[0].includes("(X) • Pro <:steam_blue:1587948039153258558> • [Liquipedia](https://liquipedia.net/counterstrike/Different_Name)"));
  const editPro = (await list()).components[0].components[0];
  const semi = (await run(3,editPro.custom_id)).components[0].components[1];
  const formPro = await run(3,semi.custom_id);
  assert.equal(formPro.components[1].component.value,pro.liquipedia);
  await run(5,formPro.custom_id,{name:"ABC",liquipedia:""});
  assert.match(await display(),/Semi-pro .* • \[Liquipedia\].*\/Auto\)/);
  env.STEAM_PROFILE_OWNER_ID = id;
  assert.match((await run(2,"verify",{id,name:"B",role:"Pro"})).content,/tích vàng/);
});

import { inventoryValue } from "../src/steam-extras.js";

test("Steam inventory pages, quantities, missing prices, and inventory cache", async t => {
  const original = globalThis.fetch;
  t.after(() => {globalThis.fetch = original;});
  const saved = new Map<string, string>();
  const ttls: number[] = [];
  const env = {FACEIT_API_KEY:"test", CATALOG_KV:{
    async get(k:string) {return JSON.parse(saved.get(k) ?? "null");},
    async put(k:string,v:string,o:{expirationTtl:number}) {saved.set(k,v);ttls.push(o.expirationTtl);},
  }} as unknown as Env;
  const id = "76561197960265743";
  const result = await lookupSteamPlayer(id, {} as Env);
  let calls = 0;
  let status = 200;
  globalThis.fetch = async (input,init) => {
    calls++;
    const url = new URL(String(input));
    if (url.host === "steamcommunity.com") {
      if(status !== 200) return new Response(null,{status});
      const next = url.searchParams.has("start_assetid");
      const asset = (assetid:string,classid:string,amount="1")=>({assetid,classid,instanceid:"0",amount});
      return Response.json({success:1,total_inventory_count:4,more_items:!next,last_assetid:"2",
        assets:next?[asset("3","a"),asset("4","c")]:[asset("1","a","2"),asset("2","b")],
        descriptions:["a","b","c"].map(classid=>({classid,instanceid:"0",market_hash_name:classid}))});
    }
    if (url.host === "open.er-api.com") return Response.json({rates:{VND:26000,CNY:7}});
    assert.equal(url.pathname,"/v1/prices/batch");
    assert.deepEqual(JSON.parse(String(init?.body)).items,["a","b","c"]);
    const usd = (ask:number)=>({ask,currency:"USD"});
    return Response.json({data:{a:{csfloat:usd(2),steam:usd(10)},b:{skinport:usd(4)},c:null}});
  };
  status = 429;
  assert.equal(await inventoryValue(env,id),"tạm không tra được");
  assert.equal(saved.size,0);
  status = 403;
  assert.equal(await inventoryValue(env,"private"),"đã ẩn");
  status = 200;
  result.inventory = await inventoryValue(env,id);
  assert.match(result.inventory,/^10\.00\$ \| [\d.]+₫$/);
  const before = calls;
  assert.equal(await inventoryValue(env,id),result.inventory);
  assert.equal(calls,before);
  assert.deepEqual(ttls,[86400,86400]);
  saved.set("steam:inventory:v1:"+id, JSON.stringify("10.00$ | 260.000₫ (thiếu giá 2 món)"));
  assert.equal(await inventoryValue(env,id),"10.00$ | 260.000₫");
});

import { parseProDirectory } from "../src/pro-index.js";

test("PRO.md resolves profiles by permanent Steam64 without FACEIT or KV", async () => {
  const directory = parseProDirectory(readFileSync("PROJECT_DOCUMENTATION/PRO.md","utf8"));
  const [id, player] = directory.entries().next().value!;
  const result = await lookupSteamPlayer(id, {} as Env);
  result.pro = player;
  const embed = buildSteamEmbed(result);
  assert.ok(embed.description.startsWith("### <:steam:1588010620425605312> "));
  assert.ok(embed.description.includes(`(${player.team}) • ${player.tier ?? "Pro"} <:steam_blue:`));
  assert.ok(embed.description.includes("[Liquipedia]("+player.liquipedia+")"));
  assert.ok(!embed.fields[0].value.includes("Team: "));
  assert.doesNotMatch(buildSteamEmbed(result,undefined,id).description,/steam_blue/);
  const line = "Test | X | https://steamcommunity.com/profiles/76561197960265743 | https://liquipedia.net/counterstrike/Test_(player)";
  assert.ok(parseProDirectory(line).get("76561197960265743")?.liquipedia.endsWith("Test_%28player%29"));
  assert.throws(()=>parseProDirectory(line+"\n"+line));
  assert.throws(()=>parseProDirectory(line.replace("liquipedia.net","example.org")));
  assert.throws(()=>parseProDirectory(line.replace("/profiles/","/id/")));
});

test("PRO.md distinguishes both tiers on the same Steam account", async () => {
  const id = "76561197960265743";
  const result = await lookupSteamPlayer(id, {} as Env);
  const row = "Test | X | https://steamcommunity.com/profiles/" + id + " | https://liquipedia.net/counterstrike/Test | ";
  for (const tier of ["Pro", "Semi-pro"]) {
    result.pro = parseProDirectory(row + tier).get(id);
    assert.ok(buildSteamEmbed(result).description.includes("(X) • " + tier + " <:steam_blue:"));
  }
  assert.throws(() => parseProDirectory(row + "VIP"));
});

test("GC reconnects once, retries an incomplete friend profile and drains queued frames before close", async t => {
  const owner = "76561197960265999", id = "76561197960265743";
  const claims = {sub:owner,aud:["client"],exp:4102444800};
  const env = { GC_STEAM_ID:owner, STEAM_REFRESH_TOKEN:"test."+btoa(JSON.stringify(claims))+".test",
    LEETIFY_API_KEY:"test" } as Env;
  let connections = 0, requests = 0;
  const original = globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch = async url => {
    if (String(url).includes("leetify")) return Response.json({ranks:{premier:12345}});
    if (String(url).includes("ISteamDirectory"))
      return Response.json({response:{serverlist:[{endpoint:"test.steamserver.net:443"}]}});
    connections++;
    const ws = new EventTarget(), empty = new Uint8Array();
    const emit = (data:Uint8Array) => ws.dispatchEvent(new MessageEvent("message",{data}));
    const gc = (type:number,body:Uint8Array) => emit(packet(5453,empty,join(
      num(1,730),num(2,type|0x80000000),bin(3,packet(type,empty,body)))));
    Object.assign(ws,{
      accept(){},close(){},
      send(bytes:Uint8Array) {
        const {type} = unpack(bytes);
        if (type===5514) {
          if (connections===1) return ws.dispatchEvent(new Event("close"));
          emit(packet(751,num(2,1),num(1,1)));
          emit(packet(767,empty,bin(2,join(fixed(1,BigInt(id)),num(2,3)))));
          gc(4004,empty);
        }
        if (type===5452) {
          requests++;
          gc(9128,bin(2,num(1,15)));
          if (requests===2) {
            gc(9128,bin(2,join(num(1,15),bin(20,join(num(6,11),num(2,15432))))));
            ws.dispatchEvent(new Event("close"));
          }
        }
      }
    });
    return Object.assign(new Response(),{webSocket:ws});
  };
  const result = await lookupSteamPlayer(id,env);
  assert.equal(connections,2);
  assert.equal(requests,2);
  assert.equal(result.gcFriend,true);
  assert.equal(result.livePremier,15432);
  assert.match(buildSteamEmbed(result).fields[0].value,/Premier: .*\(live\)/);
});
