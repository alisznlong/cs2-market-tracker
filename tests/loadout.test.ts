import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { loadoutChoices, runLoadout } from "../src/loadout.js";
import { ALL_COMMANDS } from "../src/commands.js";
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
    DB: {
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
      focused: name === "query",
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
  assert.equal(new Set(ALL_COMMANDS.map((c) => c.name)).size, 8);
  assert.match((await run("2", "public", { user: "1" })).content, /chưa tạo/);
  await run("1", "create");
  assert.match((await run("1", "create")).content, /đã có/);
  await run("2", "create");
  const choice = async (query: string) =>
    (await loadoutChoices(make("1", "add", { query }), env))[0].value;
  const emerald = await run("1", "add", { query: "m9 emerald fn" });
  assert.ok("embeds" in emerald);
  assert.match(
    emerald.embeds[0].title,
    /Gamma Doppler \(Factory New\) — Emerald/,
  );
  assert.equal(emerald.embeds[0].thumbnail?.url, "https://example.com/Emerald");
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
      /Không tìm/,
    );
  assert.match(
    (await run("2", "add", { query: "ak redline ft" })).content,
    /Đã thêm/,
  );
  assert.match((await run("1", "delete", { confirm: false })).content, /Chưa/);
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("er-api"))
      return Response.json({ rates: { VND: 26000, CNY: 7 } });
    const { items } = JSON.parse(String(init?.body));
    return Response.json({
      results: items.map((p: any) => ({
        ...p,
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
  assert.equal(report.embeds[0].thumbnail?.url, "https://example.com/Emerald");
  assert.match(report.content, /\$53\.00/);
  assert.match(report.content, /¥77\.00.*thiếu giá 2/);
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
