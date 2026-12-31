import {
  InteractionResponseType,
  InteractionType,
  verifyKey,
} from "discord-interactions";
import {
  buildMarketHashName,
  filterAutocompleteChoices,
  findCatalogItem,
  getAllCatalogItems,
  getCatalogMeta,
  getItemsByType,
} from "./catalog.js";
import { checkPattern, marketMatches, marketPattern, patternChoices, withPattern } from "./patterns.js";
import { traderMessages } from "./trader.js";
import { GUIDES } from "./guides.js";
import { checkExpiry, renew, renewalAction } from "./steam-renew.js";
import { verification, verifyAction } from "./steam-verify.js";
import { inventoryValue } from "./steam-extras.js";
import { acceptSteamInvites } from "./rank.js";
import { loadoutChoices, loadoutMessages, runLoadout } from "./loadout.js";
import {
  buildAllVariantsEmbed,
  buildPriceEmbed,
  fetchAllVariantsSummary,
  fetchMarketSummary,
} from "./openskin.js";
import {
  buildSteamEmbed,
  lookupSteamPlayer,
} from "./steam.js";
import { linkAction, steamModal, steamPanel, steamInputs, steamRequest, playerNotice } from "./steam-bindings.js";
import {
  ITEM_TYPES,
  WEAR_FLOAT_RANGES,
  type Env,
} from "./types.js";

import proMarkdown from "../PROJECT_DOCUMENTATION/PRO.md";
import { parseProDirectory } from "./pro-index.js";

const proPlayers = parseProDirectory(proMarkdown);

interface DiscordOption {
  name: string;
  type: number;
  value?: string | number | boolean;
  focused?: boolean;
  options?: DiscordOption[];
}

interface DiscordInteraction {
  member?: { user?: { id: string } };
  user?: { id: string };
  type: number;
  token: string;
  data?: {
    name?: string;
    custom_id?: string;
    components?: {component?: {custom_id?:string;value?:string}}[];
    options?: DiscordOption[];
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function getOptionValue(
  options: DiscordOption[] | undefined,
  name: string,
): string {
  return String(options?.find((opt) => opt.name === name)?.value ?? "").trim();
}

async function handleAutocomplete(
  interaction: DiscordInteraction,
  env: Env,
): Promise<Response> {
  const options = interaction.data?.options ?? [];
  const focused = options.find((opt) => opt.focused);
  if (!focused) {
    return jsonResponse({
      type: InteractionResponseType.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
      data: { choices: [] },
    });
  }

  const query = String(focused.value ?? "");
  const selectedType = getOptionValue(options, "type");
  const selectedWeapon = getOptionValue(options, "weapon");
  const selectedSkin = getOptionValue(options, "skin");

  let choices: Array<{ name: string; value: string }> = [];

  if (focused.name === "type") {
    choices = filterAutocompleteChoices(
      [...ITEM_TYPES],
      query,
      (t) => t.label,
      (t) => t.value,
    );
  } else if (focused.name === "weapon") {
    const meta = await getCatalogMeta(env);
    const weapons = (selectedType && meta?.weaponsByType[selectedType]) || [];
    choices = filterAutocompleteChoices(
      weapons,
      query,
      (w) => w,
      (w) => w,
    );
  } else if (focused.name === "skin") {
    if (selectedType) {
      const items = await getItemsByType(env, selectedType);
      const filteredByWeapon = selectedWeapon
        ? items.filter(
            (i) => i.weapon.toLowerCase() === selectedWeapon.toLowerCase(),
          )
        : items;

      choices = filterAutocompleteChoices(
        filteredByWeapon,
        query,
        (i) => i.label,
        (i) => i.id,
      );
    }
  } else if (focused.name === "pattern" && selectedType && selectedSkin) {
    const items = await getItemsByType(env, selectedType);
    choices = await patternChoices(findCatalogItem(items, selectedWeapon, selectedSkin), query);
  } else if (focused.name === "wear") {
    if (selectedType && selectedSkin) {
      const items = await getItemsByType(env, selectedType);
      const item = findCatalogItem(items, selectedWeapon, selectedSkin);

      if (!item || item.isFlatItem || item.wears.length === 0) {
        choices = [
          {
            name: "Not Applicable (Item này không có độ mòn)",
            value: "none",
          },
        ];
      } else {
        choices = filterAutocompleteChoices(
          item.wears,
          query,
          (w) =>
            WEAR_FLOAT_RANGES[w] ? `${w} (${WEAR_FLOAT_RANGES[w]})` : w,
          (w) => w,
        );
      }
    }
  } else if (focused.name === "variant") {
    const variants: Array<{ name: string; value: string }> = [
      { name: "Normal (Thường)", value: "Normal" },
    ];

    if (selectedType && selectedSkin) {
      const items = await getItemsByType(env, selectedType);
      const item = findCatalogItem(items, selectedWeapon, selectedSkin);
      if (item?.stattrak) {
        variants.push({ name: "StatTrak™", value: "StatTrak™" });
      }
      if (item?.souvenir) {
        variants.push({ name: "Souvenir", value: "Souvenir" });
      }
    } else {
      variants.push(
        { name: "StatTrak™", value: "StatTrak™" },
        { name: "Souvenir", value: "Souvenir" },
      );
    }

    choices = filterAutocompleteChoices(
      variants,
      query,
      (v) => v.name,
      (v) => v.value,
    );
  }

  return jsonResponse({
    type: InteractionResponseType.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
    data: { choices },
  });
}

async function handleMarketGetAutocomplete(
  interaction: DiscordInteraction,
  env: Env,
): Promise<Response> {
  const query = getOptionValue(interaction.data?.options, "query");
  if (!query) {
    return jsonResponse({
      type: InteractionResponseType.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
      data: { choices: [] },
    });
  }

  const focus = interaction.data?.options?.find(o => o.focused);
  if (focus?.name === "pattern") {
    const match = await resolveMarketQuery(env, query);
    return jsonResponse({
      type: InteractionResponseType.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
      data: { choices: await patternChoices(match?.item, String(focus.value ?? "")) },
    });
  }
  const entries = await getAllCatalogItems(env);
  const matches = await marketMatches(entries, query, 25);

  const choices = matches.map((m) => {
    let displayName: string;
    if (!m.wear && m.item.wears.length > 0) {
      const base = m.item.phase
        ? `${m.item.baseName} — ${m.item.phase}`
        : m.item.baseName;
      const suffix =
        m.variant === "ALL" ? "(All Wears & Variants)" : `(${m.variant} • All Wears)`;
      displayName = `${base} ${suffix}`;
    } else {
      const marketHashName = buildMarketHashName(m.item, m.wear, m.variant);
      displayName = m.item.phase
        ? `${marketHashName} — ${m.item.phase}`
        : marketHashName;
    }
    const value = `__pick__:${m.type}|${m.item.id}|${m.wear ?? ""}|${m.variant}` + (m.pattern ? "|"+m.pattern : "");
    return {
      name: (displayName + (m.pattern ? " • "+m.pattern : "")).slice(0, 100),
      value,
    };
  }).filter(c => c.value.length <= 100);

  return jsonResponse({
    type: InteractionResponseType.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
    data: { choices },
  });
}

async function resolveMarketQuery(env: Env, query: string) {
  if (!query.startsWith("__pick__:"))
    return (await marketMatches(await getAllCatalogItems(env), query, 1))[0];
  const [type,id,wear,variant,pattern=""] = query.slice("__pick__:".length).split("|");
  const item = (await getItemsByType(env,type)).find(i=>i.id===id);
  if (item) return {item,type,wear,variant:variant || "Normal",pattern};
}

async function handleMarketGetCommand(
  interaction: DiscordInteraction,
  env: Env,
): Promise<void> {
  const query = getOptionValue(interaction.data?.options, "query");

  try {
    const match = await resolveMarketQuery(env, query);
    if (!match) {
      await editOriginalResponse(env, interaction.token, {
        content: `Không tìm thấy item nào khớp với **"${query}"**. Hãy thử gõ rõ hơn (vd: \`gut knife crimson web ft\`, \`butterfly lore fn\`).`,
      });
      return;
    }

    const {item, type:itemType, wear, variant} = match;
    const pattern = await marketPattern(item, getOptionValue(interaction.data?.options, "pattern") || match.pattern);
    if (pattern.error) return editOriginalResponse(env, interaction.token, {content:pattern.error});
    if (!wear && item.wears.length > 0) {
      const variants =
        variant === "ALL"
          ? [
              "Normal",
              ...(item.stattrak ? ["StatTrak™"] : []),
              ...(item.souvenir ? ["Souvenir"] : []),
            ]
          : [variant];

      const queries = variants.flatMap((v) =>
        item.wears.map((w) => ({
          variant: v,
          wear: w,
          marketHashName: buildMarketHashName(item, w, v),
        })),
      );

      const summary = await fetchAllVariantsSummary(queries, item.phase);
      const embed = withPattern(buildAllVariantsEmbed(item, summary, itemType, pattern.seed, !!pattern.text), pattern);

      await editOriginalResponse(env, interaction.token, {
        embeds: [embed],
      });
      return;
    }

    const marketHashName = buildMarketHashName(item, wear, variant);
    const summary = await fetchMarketSummary(marketHashName, item.phase);
    const embed = withPattern(buildPriceEmbed(marketHashName, item, summary, itemType, pattern.seed, !!pattern.text), pattern);

    await editOriginalResponse(env, interaction.token, {
      embeds: [embed],
    });
  } catch (err) {
    console.error("Error handling /market-get:", err);
    await editOriginalResponse(env, interaction.token, {
      content:
        "Đã xảy ra lỗi khi tra giá từ OpenSkin API. Vui lòng thử lại sau.",
    });
  }
}

async function handleBerryHelpCommand(
  interaction: DiscordInteraction,
  env: Env,
): Promise<void> {
  const description = [
    "Bot hỗ trợ tra giá skin CS2 (**CSFloat USD/VND**, **Buff163 CNY/VND**, **Skincraft.gg 3D**), theo dõi giá trị loadout, tra cứu hồ sơ player và tổng hợp cẩm nang CS2 / Steam.",
    "",
    "### 1. Tra giá nhanh — `/market-get <query>`",
    "Gõ `vũ khí + skin + độ mòn + pattern + st/sv` rồi bấm `Enter` luôn. Có thể bỏ qua pattern và st/sv.",
    "• `/market-get AK case hardened FT 661 st` • `/market-get AWP dragon lore FN sv`",
    "• `/market-get a1 printstream mw` • `/market-get gut crimson web ft`",
    "• `/market-get m9 doppler p2 fn` • `/market-get btf lore st ft`",
    "• **Pattern:** `/market-get ak ch ft #661` hoặc `/market-get kara blue gem fn`. Gõ `ch` thay cho Case Hardened.",
    "• Chọn ô `pattern` trong `/market`, `/market-get` hoặc `/loadout add` để xem seed đặc biệt.",
    "**Mẹo gõ tắt:**",
    "• **Wear:** `fn`, `mw`, `ft`, `ww`, `bs` | **Variant:** `st`, `sv`",
    "• **Phase:** `p1`, `p2`, `p3`, `p4`, `bp`, `ruby`, `sapphire`, `emerald`",
    "• **Rifles:** `ak`/`ak47`, `m4a1`/`m4a1s`/`m4s`/`a1`, `a4`, `galil`, `scar`, `sg`, `scout`",
    "• **Pistols:** `de`/`deagle`, `dual`/`elites`, `usp`/`usps`, `glock`, `cz`, `57`/`fiveseven`, `tec`/`tec9`, `p2k`, `r8`",
    "• **SMGs / Heavy / Gear:** `mac`/`mac10`, `mp5`, `ump`, `bizon`, `mag`, `shotty`, `xm`, `zeus`",
    "• **Knives (bỏ chữ Knife):** `bfk`/`btf`/`butterfly`, `kara`/`karam`, `m9`, `daggers`, `skelly`/`skeleton`, `hunt`/`huntsman`, `bowie`, `classic`, `falchion`, `flip`, `gut`, `kukri`, `navaja`, `nomad`, `paracord`, `stiletto`, `survival`, `talon`, `ursus`",
    "",
    "### 2. Tra chi tiết từng bước — `/market`",
    "Chọn lần lượt `type` → `weapon` → `skin` → `wear` → `variant` (nhấn `Tab` để nhảy ô). Hỗ trợ đầy đủ Súng, Dao, Găng tay, Cases, Stickers, Agents, Charms...",
    "",
    "### 3. Tra cứu player CS2 — `/steam player`",
    "Nhập **Link Steam**, **Custom ID**, **Steam64 ID**, hoặc **Friend Code** (`XXXXX-XXXX`):",
    "• Xem Steam64, ngày tạo acc, giờ chơi CS2, tình trạng ban + link Steam / FACEIT / CSStats.gg / Leetify / CSRep (csteam) / csst.at (.rip) / cstracker.",
    "• Xem CS2 (Premier, Friend code, XP Level, Commendations), **CSTracker** (Trust Score, VAC Live, Preaim, TTD, Accuracy, AFK, Team damage), **FACEIT** & **Leetify**.",
    "• `/steam link` — Mỗi tài khoản Steam chỉ liên kết với một Discord. Đã tự liên kết thì bấm **Gỡ liên kết Steam** để đổi.",
    "• `/steam-me` xem hồ sơ của mình. `/steam user member:@user` xem hồ sơ người khác. Tra bằng tên Discord hoặc ID Steam đã liên kết sẽ ping người được tra.",
    "• Điểm Premier ưu tiên CS2 GC (live), nếu không có thì dùng Leetify.",
    "• **Admin** dùng `/steam link user:@user` để liên kết hoặc gỡ giúp người khác.",
    "• **Admin** dùng `/steam verify` để cấp tích, `/steam verify-list` để sửa hoặc xóa. Với Content creator, nhập `tt yt fb tw` cho các nền tảng muốn gắn nhé!",
    "",
    "### 4. Cẩm nang CS2 & Steam — `/guide`",
    "• `/guide cs <mục>`: Mua/bán skin, mua Prime, lấy lại Prime, check legit, Trust Factor, Cooldown, map tập, chế độ chơi, xem demo FACEIT & VAC Live...",
    "• `/guide steam <mục>`: Phòng tránh scam, lấy lại acc bị hack, tăng Level Steam, kết bạn acc Limited, extension & link hỗ trợ.",
    "",
    "### 5. Tạo & xem loadout CS2 — `/loadout`",
    "Mỗi người có 1 loadout công khai, chỉ bạn mới sửa được. Thêm món đầu tiên là bot tự tạo luôn:",
    "• `/loadout add query:m9 emerald fn` — Gõ tắt như `/market-get`, chọn gợi ý hoặc bấm `Enter` luôn.",
    "• `/loadout view` — Xem riêng loadout của mình + tổng giá **CSFloat** & **Buff163**.",
    "• `/loadout edit` để đổi món, `/loadout remove` để bỏ món. Chọn món trong ô `item`.",
    "• `/loadout delete confirm:true` — Xóa cả loadout.",
    "• `/loadout-view @user` — Ping người muốn xem, bot hiện đầy đủ các món trong loadout của người đó.",
    "",
    "### 6. Xem loadout custom — `/loadout-custom <name>`",
    "• `/loadout-custom name:panda` — Gõ tên hoặc chọn gợi ý để xem cả bộ, không cần ping ai.",
    "**Dành cho admin:**",
    "• `/loadout-custom-set name:panda` — Tạo hoặc mở bộ `panda`.",
    "• `/loadout-custom-set name:panda query:ak redline ft` — Thêm AK Redline FT vào bộ.",
    "• Chọn `action:edit` để đổi món, `action:remove` để bỏ món hoặc `action:delete confirm:true` để xóa cả bộ.",
  ].join("\n");
  const traderHelp = [
    "• `/trader` — Xem danh sách trader, link Facebook, Steam và bài check legit trong Chợ dời.",
    "Hiển thị link chính và link cố định của **VN-CS:GO Chợ dời** và **VN-CS2 Chợ dời (dự phòng)** để tránh vào nhầm group giả mạo.",
  ].join("\n");

  const embed = {
    title: "berry's market tracker — Hướng dẫn sử dụng",
    color: 0x5865f2,
    description,
    fields: [{ name: "7. Trader & Link Group Chợ dời chuẩn — `/chodoi`", value: traderHelp }],
    footer: { text: "berry's market tracker" },
  };

  await editOriginalResponse(env, interaction.token, {
    embeds: [embed],
  });
}

async function handleChodoiCommand(
  interaction: DiscordInteraction,
  env: Env,
): Promise<void> {
  const embeds = [
    {
      title: "VN-CS:GO Chợ dời",
      url: "https://www.facebook.com/groups/vncsgocd/",
      color: 0x1877f2,
      description: [
        "• Link chính: https://www.facebook.com/groups/vncsgocd/",
        "• Link cố định: https://www.facebook.com/groups/1063177024092762",
      ].join("\n"),
    },
    {
      title: "VN-CS2 Chợ dời (group dự phòng)",
      url: "https://www.facebook.com/groups/vncs2cd/",
      color: 0x1877f2,
      description: [
        "• Link chính: https://www.facebook.com/groups/vncs2cd/",
        "• Link cố định: https://www.facebook.com/groups/448422310914067",
      ].join("\n"),
    },
  ];

  await editOriginalResponse(env, interaction.token, { embeds });
}

async function sendFollowupMessage(
  env: Env,
  interactionToken: string,
  payload: unknown,
  retries = 0,
): Promise<void> {
  const url = `https://discord.com/api/v10/webhooks/${env.DISCORD_APPLICATION_ID}/${interactionToken}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (res.status === 429 && retries > 0) {
    const body = await res.json() as {retry_after?:number};
    const delay=Number(body.retry_after??1);
    if(Number.isFinite(delay) && delay>=0 && delay<=8){
      await new Promise(resolve=>setTimeout(resolve, Math.ceil(delay*1000)+100));
      return sendFollowupMessage(env,interactionToken,payload,retries-1);
    }
  }
  if (!res.ok) {
    console.error(
      "Failed to send Discord followup message:",
      res.status,
      res.bodyUsed ? "" : await res.text(),
    );
  }
}

function handleGuideAutocomplete(interaction: DiscordInteraction): Response {
  const options = interaction.data?.options ?? [];
  const category = getOptionValue(options, "category");
  const focused = options.find((opt) => opt.focused);
  const query = String(focused?.value ?? "");

  const entries = Object.entries(GUIDES).filter(
    ([, entry]) => !category || entry.group === category,
  );

  const choices = filterAutocompleteChoices(
    entries,
    query,
    ([, entry]) => entry.title,
    ([key]) => key,
  );

  return jsonResponse({
    type: InteractionResponseType.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
    data: { choices },
  });
}

async function handleGuideCommand(
  interaction: DiscordInteraction,
  env: Env,
): Promise<void> {
  const options = interaction.data?.options ?? [];
  const category = getOptionValue(options, "category");
  const topic = getOptionValue(options, "topic");

  let guide: (typeof GUIDES)[string] | undefined = GUIDES[topic];
  if (!guide && topic) {
    const q = topic.toLowerCase();
    const matched = Object.entries(GUIDES).find(
      ([key, entry]) =>
        (!category || entry.group === category) &&
        (key.toLowerCase().includes(q) || entry.title.toLowerCase().includes(q)),
    );
    guide = matched?.[1];
  }

  if (!guide) {
    await editOriginalResponse(env, interaction.token, {
      content: "Không tìm thấy bài hướng dẫn tương ứng.",
    });
    return;
  }

  const color = guide.group === "cs" ? 0xf59e0b : 0x1b2838;
  const totalChunks = guide.chunks.length;
  const allEmbeds = guide.chunks.map((chunk, idx) => ({
    title: guide.partTitles?.[idx + 1] ?? (
      idx === 0
        ? guide.title
        : `${guide.title} (phần ${idx + 1}/${totalChunks})`),
    description: chunk,
    color,
  }));

  // Discord giới hạn tổng 6000 ký tự embeds cho 1 message
  const batches: Array<typeof allEmbeds> = [];
  let currentBatch: typeof allEmbeds = [];
  let currentChars = 0;

  for (const embed of allEmbeds) {
    const len = embed.title.length + embed.description.length + 100;
    if (currentBatch.length > 0 && currentChars + len > 5600) {
      batches.push(currentBatch);
      currentBatch = [];
      currentChars = 0;
    }
    currentBatch.push(embed);
    currentChars += len;
  }
  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }

  await editOriginalResponse(env, interaction.token, {
    embeds: batches[0],
  });

  for (let i = 1; i < batches.length; i++) {
    await sendFollowupMessage(env, interaction.token, {
      embeds: batches[i],
    });
  }
}

async function handleSteamCommand(
  interaction: DiscordInteraction,
  env: Env,
  input: ReturnType<typeof steamInputs>,
  prepared?: Promise<Awaited<ReturnType<typeof steamRequest>>>,
  lateNotice?: Promise<ReturnType<typeof steamInputs>["notice"]>,
): Promise<void> {
  try {
    const request = await (prepared ?? steamRequest(
      env, interaction.data?.name ?? "", input.actor, input.player, input.user,
    ));
    if ("content" in request) {
      await editOriginalResponse(env, interaction.token, {
        content: input.notice ? input.notice.content + "\n" + request.content : request.content,
        allowed_mentions: { parse: [] },
      });
      return;
    }

    const [result, verified, inventory] = await Promise.all([
      lookupSteamPlayer(request.steam64Id, env),
      verification(env, request.steam64Id).catch(() => {
        console.error("Steam verification lookup failed");
        return null;
      }),
      inventoryValue(env, request.steam64Id),
    ]);
    result.inventory = inventory;
    result.pro = proPlayers.get(request.steam64Id);
    const embed = buildSteamEmbed(result, env.GC_STEAM_ID, env.STEAM_PROFILE_OWNER_ID, verified);

    await editOriginalResponse(env, interaction.token, {
      embeds: [embed],
    });
    // An edit to a deferred response cannot reliably trigger a notification.
    const notice = await lateNotice;
    if (notice) await sendFollowupMessage(env, interaction.token, notice, 1).catch(() => {});
  } catch {
    console.error("Steam request failed");
    await editOriginalResponse(env, interaction.token, {
      content:
        "Đã xảy ra lỗi khi tra cứu thông tin player. Vui lòng thử lại sau.",
    });
  }
}

async function editOriginalResponse(
  env: Env,
  interactionToken: string,
  payload: unknown,
): Promise<void> {
  const url = `https://discord.com/api/v10/webhooks/${env.DISCORD_APPLICATION_ID}/${interactionToken}/messages/@original`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    console.error(
      "Failed to update Discord interaction response:",
      res.status,
      await res.text(),
    );
  }
}

async function handleMarketCommand(
  interaction: DiscordInteraction,
  env: Env,
): Promise<void> {
  const options = interaction.data?.options ?? [];
  const typeValue = getOptionValue(options, "type");
  const weaponValue = getOptionValue(options, "weapon");
  const skinValue = getOptionValue(options, "skin");
  const wearValue = getOptionValue(options, "wear");
  const variantValue = getOptionValue(options, "variant") || "Normal";

  try {
    const items = await getItemsByType(env, typeValue);
    if (items.length === 0) {
      await editOriginalResponse(env, interaction.token, {
        content: `Không tìm thấy dữ liệu cho nhóm **${typeValue}**. Hãy chạy workflow đồng bộ catalog trước.`,
      });
      return;
    }

    const item = findCatalogItem(items, weaponValue, skinValue);
    if (!item) {
      await editOriginalResponse(env, interaction.token, {
        content: `Không tìm thấy item khớp với **${weaponValue} | ${skinValue}**. Hãy chọn từ danh sách gợi ý (Tab).`,
      });
      return;
    }

    const pattern = await checkPattern(item, getOptionValue(options, "pattern"));
    if (pattern.error) return editOriginalResponse(env, interaction.token, {content:pattern.error});
    const marketHashName = buildMarketHashName(item, wearValue, variantValue);
    const summary = await fetchMarketSummary(marketHashName, item.phase);
    const embed = withPattern(buildPriceEmbed(marketHashName, item, summary, typeValue, pattern.seed, !!pattern.text), pattern);

    await editOriginalResponse(env, interaction.token, {
      embeds: [embed],
    });
  } catch (err) {
    console.error("Error handling /market:", err);
    await editOriginalResponse(env, interaction.token, {
      content:
        "Đã xảy ra lỗi khi tra giá từ OpenSkin API. Vui lòng thử lại sau.",
    });
  }
}

export default {
  async scheduled(_event: ScheduledController, env: Env) {
    const token = await checkExpiry(env);
    if (token) await acceptSteamInvites(env, token);
  },

  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    if (request.method === "GET") {
      return new Response("CS2 Market Discord Bot is running.", {
        status: 200,
      });
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    const signature = request.headers.get("X-Signature-Ed25519");
    const timestamp = request.headers.get("X-Signature-Timestamp");
    const rawBody = await request.text();

    if (!signature || !timestamp) {
      return new Response("Missing signature headers", { status: 401 });
    }

    const isValid = await verifyKey(
      rawBody,
      signature,
      timestamp,
      env.DISCORD_PUBLIC_KEY,
    );
    if (!isValid) {
      return new Response("Invalid request signature", { status: 401 });
    }

    const interaction = JSON.parse(rawBody) as DiscordInteraction;

    if (interaction.type === InteractionType.PING) {
      return jsonResponse({ type: InteractionResponseType.PONG });
    }

    const command = interaction.data?.name ?? "";
    const actor = interaction.member?.user?.id ?? interaction.user?.id ?? "";
    if (interaction.type === InteractionType.APPLICATION_COMMAND && command === "trader") {
      ctx.waitUntil(traderMessages(env).then(async ([first, ...more]) => {
        await editOriginalResponse(env, interaction.token, first);
        for (const message of more) await sendFollowupMessage(env, interaction.token, message, 2);
      }));
      return jsonResponse({ type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE });
    }
    const branch = interaction.data?.options?.[0];
    const panel = interaction.type === InteractionType.APPLICATION_COMMAND && command === "steam" && branch?.name === "link";
    const customId = interaction.data?.custom_id ?? "";
    const verifyCommand = interaction.type === 2 && command === "steam" &&
      (branch?.name === "verify" || branch?.name === "verify-list");
    if (verifyCommand || customId.startsWith("sv:")) {
      const fields: Record<string,string> = {};
      for (const option of branch?.options ?? []) fields[option.name] = String(option.value ?? "");
      for (const { component } of interaction.data?.components ?? []) {
        if (component?.custom_id) fields[component.custom_id] = component.value ?? "";
      }
      const action = verifyCommand ? branch.name : customId;
      const response = verifyAction(env, actor, interaction.type, action, fields)
        .catch(() => ({ type: 4, data: { flags: 64, content: "Không thể xử lý xác minh Steam. Hãy thử lại nhé." } }));
      if ((verifyCommand && action === "verify" && fields.role === "Content creator") ||
          (interaction.type === 3 && customId.startsWith(`sv:${actor}:role:`))) {
        return jsonResponse(await response);
      }
      ctx.waitUntil(response.then(({data}) => editOriginalResponse(env, interaction.token, data)));
      return jsonResponse({ type: 5, data: { flags: 64 } });
    }
    if (customId.startsWith("gcqr:")) {
      const action = renewalAction(actor, customId, env.GC_DISCORD_OWNER_ID);
      if (interaction.type !== InteractionType.MESSAGE_COMPONENT || !action || !env.STEAM_SESSION_KEY) {
        return jsonResponse({type: 4, data: {flags: 64, content: "Thao tác không khả dụng."}});
      }
      ctx.waitUntil(renew(env, actor, customId, interaction.token));
      return jsonResponse(action === "open"
        ? {type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE, data: {flags: 64}}
        : {type: InteractionResponseType.DEFERRED_UPDATE_MESSAGE});
    }
    if (panel || customId.startsWith("steam:")) {
      const action = panel
        ? {action:"view", target:getOptionValue(branch?.options,"user") || actor, expected:undefined}
        : linkAction(env, actor, customId);
      const click = interaction.type === InteractionType.MESSAGE_COMPONENT;
      if (click && action?.action === "open") {
        return jsonResponse({type:InteractionResponseType.MODAL, data:steamModal(actor,action.target)});
      }
      if (!action || !(panel || (click && action.action==="remove") ||
        (interaction.type===InteractionType.MODAL_SUBMIT && action.action==="save"))) {
        return jsonResponse({type:4,data:{flags:64,content:"Thao tác không hợp lệ. Hãy mở lại `/steam link`."}});
      }
      const player = interaction.data?.components?.find(c=>c.component?.custom_id==="player")?.component?.value ?? "";
      ctx.waitUntil(steamPanel(env,actor,action.target,action.action,player,action.expected)
        .catch(()=>({content:"Không thể cập nhật liên kết. Hãy thử lại bằng `/steam link`.",components:[]}))
        .then(payload=>editOriginalResponse(env,interaction.token,payload)));
      return jsonResponse(panel
        ? {type:InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,data:{flags:64}}
        : {type:InteractionResponseType.DEFERRED_UPDATE_MESSAGE});
    }
    const isLoadout = ["loadout", "loadout-view", "loadout-custom", "loadout-custom-set"].includes(command);
    if (isLoadout && interaction.type === InteractionType.APPLICATION_COMMAND) {
      ctx.waitUntil(runLoadout(interaction, env).catch(() => {
        console.error("Loadout request failed");
        return { content: "Không thể xử lý loadout. Vui lòng thử lại sau." };
      }).then(async payload => {
        const [first, ...more] = loadoutMessages(payload);
        await editOriginalResponse(env, interaction.token, first);
        for(const next of more) await sendFollowupMessage(env, interaction.token, next, 2);
      }));
      return jsonResponse({
        type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
        data: { flags: command === "loadout" || command === "loadout-custom-set" ? 64 : 0 },
      });
    }

    if (interaction.type === InteractionType.APPLICATION_COMMAND_AUTOCOMPLETE) {
      if (isLoadout) {
        const choices = await loadoutChoices(interaction, env).catch(() => []);
        return jsonResponse({ type: InteractionResponseType.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT, data: { choices } });
      }
      if (interaction.data?.name === "market-get") {
        return handleMarketGetAutocomplete(interaction, env);
      }
      if (interaction.data?.name === "guide") {
        return handleGuideAutocomplete(interaction);
      }
      return handleAutocomplete(interaction, env);
    }

    if (
      interaction.type === InteractionType.APPLICATION_COMMAND &&
      interaction.data?.name === "market"
    ) {
      ctx.waitUntil(handleMarketCommand(interaction, env));
      return jsonResponse({
        type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
      });
    }

    if (
      interaction.type === InteractionType.APPLICATION_COMMAND &&
      interaction.data?.name === "market-get"
    ) {
      ctx.waitUntil(handleMarketGetCommand(interaction, env));
      return jsonResponse({
        type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
      });
    }

    if (
      interaction.type === InteractionType.APPLICATION_COMMAND &&
      ["steam", "steam-me"].includes(command)
    ) {
      const input = steamInputs(command, interaction.member?.user?.id ?? interaction.user?.id ?? "", interaction.data?.options ?? []);
      if (command === "steam" && input.player && !input.user) {
        const request = steamRequest(env, command, input.actor, input.player, "")
          .catch(() => ({content: "Không thể tra cứu Steam. Vui lòng thử lại sau."}));
        const notice = request.then(r => "steam64Id" in r
          ? playerNotice(env, input.actor, r.steam64Id) : undefined).catch(() => undefined);
        // Leave enough time to acknowledge Discord when Steam vanity or D1 is slow.
        const timeout = Symbol("slow lookup");
        const early = await Promise.race([notice, new Promise<typeof timeout>(resolve =>
          setTimeout(() => resolve(timeout), 1200))]);
        if (early !== timeout) input.notice = early;
        ctx.waitUntil(handleSteamCommand(interaction, env, input, request, early === timeout ? notice : undefined));
      } else {
        ctx.waitUntil(handleSteamCommand(interaction, env, input));
      }
      // Send the mention on creation. The later embed edit does not ping again.
      if (input.notice) {
        return jsonResponse({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: input.notice,
        });
      }
      return jsonResponse({
        type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
      });
    }

    if (
      interaction.type === InteractionType.APPLICATION_COMMAND &&
      interaction.data?.name === "berry-help"
    ) {
      ctx.waitUntil(handleBerryHelpCommand(interaction, env));
      return jsonResponse({
        type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
      });
    }

    if (
      interaction.type === InteractionType.APPLICATION_COMMAND &&
      interaction.data?.name === "chodoi"
    ) {
      ctx.waitUntil(handleChodoiCommand(interaction, env));
      return jsonResponse({
        type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
      });
    }

    if (
      interaction.type === InteractionType.APPLICATION_COMMAND &&
      interaction.data?.name === "guide"
    ) {
      ctx.waitUntil(handleGuideCommand(interaction, env));
      return jsonResponse({
        type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
      });
    }

    return new Response("Unknown interaction", { status: 400 });
  },
};
