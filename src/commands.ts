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
  description: "Hướng dẫn chi tiết về CS2 & Steam (từ Steam-Guide)",
  options: [
    {
      name: "cs",
      description: "Hướng dẫn về CS2 (mua bán skin, Prime, Trust Factor...)",
      type: 2, // SUB_COMMAND_GROUP
      options: [
        {
          name: "ban-skin",
          description: "Cách bán skin CS2",
          type: 1,
        },
        {
          name: "che-do-choi",
          description: "Các chế độ chơi CS2",
          type: 1,
        },
        {
          name: "cooldown",
          description: "Cơ chế Cooldown / Phạt ban CS2",
          type: 1,
        },
        {
          name: "map-tap",
          description: "Map tập CS2 (Workshop)",
          type: 1,
        },
        {
          name: "legit",
          description: "Kĩ năng mua bán & check legit trên Chợ dời",
          type: 1,
        },
        {
          name: "mua-prime",
          description: "Cách mua Prime CS2 giá tối ưu & an toàn",
          type: 1,
        },
        {
          name: "mua-skin",
          description: "Cách mua skin CS2",
          type: 1,
        },
        {
          name: "prime-recover",
          description: "Lấy lại Prime bị mất / bị refund",
          type: 1,
        },
        {
          name: "tinh-nang-khac",
          description: "Các tính năng khác trong CS2 (Weekly Drop, Armory...)",
          type: 1,
        },
        {
          name: "trust-factor",
          description: "Trust Factor trong CS2",
          type: 1,
        },
        {
          name: "demo-faceit",
          description: "Cách tải và xem demo trận đấu FACEIT (CS2)",
          type: 1,
        },
        {
          name: "demo-vaclive",
          description: "Cách tải và xem demo trận đấu VAC Live (CS2)",
          type: 1,
        },
      ],
    },
    {
      name: "steam",
      description: "Hướng dẫn về Steam (scam, khôi phục acc, level, links...)",
      type: 2, // SUB_COMMAND_GROUP
      options: [
        {
          name: "extension",
          description: "Extension hỗ trợ Steam & CS2",
          type: 1,
        },
        {
          name: "ket-ban-limited",
          description: "Cách kết bạn khi acc Steam bị Limited ($5)",
          type: 1,
        },
        {
          name: "level",
          description: "Các hình thức tăng Level Steam",
          type: 1,
        },
        {
          name: "links",
          description: "Các đường link hỗ trợ Steam & CS2",
          type: 1,
        },
        {
          name: "recovery",
          description: "Lấy lại tài khoản Steam bị hack",
          type: 1,
        },
        {
          name: "scam",
          description: "Các hình thức lừa đảo trên Steam / Chợ dời CS",
          type: 1,
        },
      ],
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
