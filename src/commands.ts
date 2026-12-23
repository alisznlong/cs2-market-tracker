export const MARKET_COMMAND = {
  name: "market",
  description: "Tra giá skin và item CS2 trên BUFF163 và CSFloat",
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
    "Tra giá nhanh bằng từ khóa (Ví dụ: m9 ruby fn)",
  options: [
    {
      name: "query",
      description:
        "Nhập nhanh tên item + wear/st/sv (Ví dụ: m9 ruby fn)",
      type: 3, // STRING
      required: true,
      autocomplete: true,
    },
  ],
} as const;

export const STEAM_COMMAND = {
  name: "steam",
  description:
    "Tra cứu nhanh thông tin player CS2",
  options: [
    {
      name: "player",
      description:
        "Link Steam, Steam64 ID, Custom ID, hoặc Friend Code",
      type: 3, // STRING
      required: true,
    },
  ],
} as const;

export const BERRY_HELP_COMMAND = {
  name: "berry-help",
  description: "Xem hướng dẫn sử dụng các lệnh của bot",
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

export const ALL_COMMANDS = [
  MARKET_COMMAND,
  MARKET_GET_COMMAND,
  STEAM_COMMAND,
  BERRY_HELP_COMMAND,
  CHODOI_COMMAND,
  GUIDE_COMMAND,
] as const;
