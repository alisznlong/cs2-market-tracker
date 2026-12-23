export const MARKET_COMMAND = {
  name: "market",
  description: "Tra giá skin và item CS2 từ ByMykel CSGO-API & OpenSkin",
  options: [
    {
      name: "type",
      description: "Kiểu vũ khí hoặc loại item (Rifles, Pistols, Knives, Cases...)",
      type: 3, // STRING
      required: true,
      autocomplete: true,
    },
    {
      name: "weapon",
      description: "Tên vũ khí hoặc nhóm item (ví dụ: AK-47, M4A4, Karambit...)",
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
      description: "Độ mòn / Float (Factory New, Minimal Wear, Field-Tested...)",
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
  ],
} as const;

export const MARKET_GET_COMMAND = {
  name: "market-get",
  description:
    "Tra giá nhanh bằng từ khóa (vd: gut knife crimson web ft, butterfly lore ft)",
  options: [
    {
      name: "query",
      description:
        "Nhập nhanh tên item + wear/st/sv (vd: ak redline st ft, m9 doppler p2 fn)",
      type: 3, // STRING
      required: true,
      autocomplete: true,
    },
  ],
} as const;

export const STEAM_COMMAND = {
  name: "steam",
  description:
    "Tra cứu nhanh thông tin player CS2 (Steam, Faceit, Leetify, Premier, VAC)",
  options: [
    {
      name: "player",
      description:
        "Link Steam, Steam64 ID, Custom ID, hoặc Friend Code (vd: A4DJY-RYNE)",
      type: 3, // STRING
      required: true,
    },
  ],
} as const;

export const BERRY_HELP_COMMAND = {
  name: "berry-help",
  description: "Xem hướng dẫn sử dụng các lệnh của Berry's Market Tracker",
} as const;

export const CHODOI_COMMAND = {
  name: "chodoi",
  description: "Hiển thị link 2 group Facebook VN-CS:GO / VN-CS2 Chợ dời",
} as const;

export const ALL_COMMANDS = [
  MARKET_COMMAND,
  MARKET_GET_COMMAND,
  STEAM_COMMAND,
  BERRY_HELP_COMMAND,
  CHODOI_COMMAND,
] as const;
