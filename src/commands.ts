const patternOption = {
  name: "pattern",
  type: 3,
  description: "Chọn pattern đặc biệt hoặc nhập seed (vd: 661, Blue Gem)",
  required: false,
  autocomplete: true,
};

export const MARKET_COMMAND = {
  name: "market",
  description: "Tra giá skin và item CS2 trên BUFF163 và CSFloat",
  options: [
    {
      name: "type",
      description:
        "Kiểu vũ khí hoặc loại item (Rifles, Pistols, Knives, Cases...)",
      type: 3, // STRING
      required: true,
      autocomplete: true,
    },
    {
      name: "weapon",
      description:
        "Tên vũ khí hoặc nhóm item (ví dụ: AK-47, M4A4, Karambit...)",
      type: 3, // STRING
      required: true,
      autocomplete: true,
    },
    {
      name: "skin",
      description: "Tên skin hoặc tên item cụ thể",
      type: 3, // STRING
      required: true,
      autocomplete: true,
    },
    {
      name: "wear",
      description:
        "Độ mòn / Float (Factory New, Minimal Wear, Field-Tested...)",
      type: 3, // STRING
      required: false,
      autocomplete: true,
    },
    {
      name: "variant",
      description: "Biến thể (Normal, StatTrak™, Souvenir)",
      type: 3, // STRING
      required: false,
      autocomplete: true,
    },
    patternOption,
  ],
} as const;

export const MARKET_GET_COMMAND = {
  name: "market-get",
  description: "Tra giá nhanh bằng từ khóa (Ví dụ: m9 ruby fn)",
  options: [
    {
      name: "query",
      description: "Vũ khí + skin + độ mòn + pattern + st/sv (VD: AK case hardened FT 661 st, AWP dragon lore FN sv)",
      type: 3, // STRING
      required: true,
      autocomplete: true,
    },
    patternOption,
  ],
} as const;

const steamPlayer = {
  name: "player",
  description: "Link Steam, Steam64 ID, vanity hoặc Friend Code",
  type: 3,
} as const;
const steamTarget = {
  name: "user",
  description: "Chỉ admin dùng khi quản lý liên kết của người khác",
  type: 6,
} as const;

import { roles } from "./steam-badges.js";

export const STEAM_COMMAND = {
  name: "steam",
  description: "Tra cứu nhanh thông tin player CS2",
  options: [
    {
      type: 1,
      name: "player",
      description: "Tra trực tiếp bằng Steam64, vanity, link Steam hoặc Friend Code",
      options: [{ ...steamPlayer, name: "id", required: true }],
    },
    {
      type: 1,
      name: "user",
      description: "Xem hồ sơ Steam và thông báo cho người được chọn",
      options: [{ type: 6, name: "member", description: "Chọn người dùng Discord", required: true }],
    },
    {
      type: 1,
      name: "link",
      description: "Liên kết hoặc gỡ tài khoản Steam",
      options: [{ ...steamTarget, required: false }],
    },
    {
      type: 1, name: "verify", description: "Admin • Cấp tích cho hồ sơ Steam",
      options: [
        { ...steamPlayer, name: "id", required: true },
        { type: 3, name: "name", description: "Tên hiển thị", required: true, max_length: 48 },
        { type: 3, name: "role", description: "Vai trò", required: true,
          choices: roles.map(name => ({ name, value: name })) },
        { type: 3, name: "platform", description: "Content creator • Nhập tt yt fb tw tùy chọn, cách nhau bằng dấu cách", required: false },
        { type: 3, name: "liquipedia", description: "Pro hoặc Semi-pro • Tên trang Liquipedia của tuyển thủ, ví dụ Donk", required: false, max_length: 100 },
      ],
    },
    { type: 1, name: "verify-list", description: "Admin • Xem, sửa và xóa xác minh Steam riêng tư", options: [] },
  ],
} as const;

export const STEAM_ME_COMMAND = {
  name: "steam-me",
  description: "Xem hồ sơ Steam đã liên kết của mình",
} as const;

export const BERRY_HELP_COMMAND = {
  name: "berry-help",
  description: "Xem hướng dẫn sử dụng các lệnh của bot",
} as const;

export const TRADER_COMMAND = {
  name: "trader",
  description: "Xem danh sách trader, Facebook, Steam và bài check legit Chợ dời",
} as const;

export const CHODOI_COMMAND = {
  name: "chodoi",
  description: "Hiển thị link Chợ dời CS",
} as const;

export const GUIDE_COMMAND = {
  name: "guide",
  description: "Hướng dẫn chi tiết về CS2 & Steam",
  options: [
    {
      name: "category",
      description: "Chọn nhóm hướng dẫn (CS2 hoặc Steam)",
      type: 3, // STRING
      required: true,
      choices: [
        { name: "CS2", value: "cs" },
        { name: "Steam", value: "steam" },
      ],
    },
    {
      name: "topic",
      description: "Chọn bài hướng dẫn cụ thể",
      type: 3, // STRING
      required: true,
      autocomplete: true,
    },
  ],
} as const;

const queryOption = {
  type: 3,
  name: "query",
  description: "Gõ tên viết tắt rồi Enter (vd: m9 emerald fn) hoặc chọn gợi ý",
  required: true,
  autocomplete: true,
};
const itemOption = {
  type: 3,
  name: "item",
  description: "Chọn dòng vật phẩm",
  required: true,
  autocomplete: true,
};
const pageOption = {
  type: 4,
  name: "page",
  description: "Trang kết quả",
  min_value: 1,
};

export const LOADOUT_COMMAND = {
  name: "loadout",
  description: "Quản lý loadout CS2 của bạn và xem giá trị hiện tại",
  options: [
    {
      type: 1,
      name: "view",
      description: "Xem vật phẩm và tổng giá",
      options: [pageOption],
    },
    {
      type: 1,
      name: "delete",
      description: "Xóa loadout và toàn bộ vật phẩm bên trong",
      options: [
        {
          type: 5,
          name: "confirm",
          description: "Chọn True để xác nhận xóa",
          required: true,
        },
      ],
    },
    {
      type: 1,
      name: "add",
      description: "Thêm vật phẩm và tự tạo loadout công khai nếu chưa có",
      options: [queryOption, patternOption],
    },
    {
      type: 1,
      name: "edit",
      description: "Thay vật phẩm trong loadout",
      options: [itemOption, queryOption, patternOption],
    },
    {
      type: 1,
      name: "remove",
      description: "Xóa một dòng vật phẩm",
      options: [itemOption],
    },
  ],
};

export const LOADOUT_VIEW_COMMAND = {
  name: "loadout-view",
  description: "Xem loadout CS2 của người khác",
  options: [
    {
      type: 6,
      name: "user",
      description: "Người dùng Discord",
      required: true,
    },
  ],
};

const customName = {
  type: 3,
  name: "name",
  description: "Tên loadout tùy chỉnh, ví dụ panda",
  required: true,
  autocomplete: true,
  max_length: 50,
};

export const LOADOUT_CUSTOM_COMMAND = {
  name: "loadout-custom",
  description: "Xem tất cả vật phẩm trong loadout tùy chỉnh",
  options: [customName],
};

export const LOADOUT_CUSTOM_SET_COMMAND = {
  name: "loadout-custom-set",
  description: "Quản trị viên tạo hoặc quản lý loadout tùy chỉnh theo tên",
  options: [
    customName,
    {
      type: 3,
      name: "action",
      description: "Bỏ trống để tạo hoặc mở bộ, nhập query để thêm món",
      choices: [
        { name: "Thêm vật phẩm", value: "add" },
        { name: "Thay vật phẩm", value: "edit" },
        { name: "Xóa vật phẩm", value: "remove" },
        { name: "Xóa cả loadout", value: "delete" },
      ],
    },
    { ...itemOption, required: false },
    { ...queryOption, required: false },
    patternOption,
    { type: 5, name: "confirm", description: "Chọn True khi xóa cả loadout" },
  ],
};

export const ALL_COMMANDS = [
  LOADOUT_CUSTOM_COMMAND,
  LOADOUT_CUSTOM_SET_COMMAND,
  LOADOUT_COMMAND,
  LOADOUT_VIEW_COMMAND,
  MARKET_COMMAND,
  MARKET_GET_COMMAND,
  STEAM_COMMAND,
  STEAM_ME_COMMAND,
  BERRY_HELP_COMMAND,
  CHODOI_COMMAND,
  TRADER_COMMAND,
  GUIDE_COMMAND,
] as const;
