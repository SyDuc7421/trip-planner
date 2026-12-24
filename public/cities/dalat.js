// Everything specific to Đà Lạt. For another city, add a file like this one and a line in index.js.

const VEXERE = { domain: "vexere.com", url: "https://blog.vexere.com/chi-phi-du-lich-da-lat-tu-tuc/", date: "2026-10-07" };
const FINHAY = { domain: "finhay.com.vn", url: "https://www.finhay.com.vn/dia-diem-du-lich-da-lat", date: "2026-02-02" };

export default {
  id: "dalat",
  name: "Đà Lạt",

  theme: {
    icon: "mountains", // from icons.js, for the browser tab and for sights in the schedule
    pine: "#1F3A34",
    mist: "#E9EEEC",
    wall: "#D9A19A",
    // Accent color by travel month, only for fills and borders.
    accent: (month) => (month <= 2 ? "#C2557A" : month <= 4 ? "#6F5FA3" : month <= 9 ? "#4A6FA5" : "#E0A21B"),
    dusk: "#27465a",
    photo: {
      src: "cities/dalat.webp",
      small: "cities/dalat-small.webp",
      by: "Pete Walls",
      page: "https://unsplash.com/photos/a-grassy-field-with-trees-and-mountains-in-the-background-Fl3bY0hWXv4",
    },
    title: "Đi Đà Lạt mấy hôm?",
    intro: "Chọn ngày, có ngay lịch từng buổi và số tiền cần mang.",
  },

  // Percentage of days with at least 1 mm of rain per [morning, afternoon, evening], January to December, 2016–2025.
  // Computed from hourly Open-Meteo Historical Weather API data, fetched 2026-12-24.
  rain: {
    lat: 11.94, lng: 108.44,
    months: [[5, 16, 3], [6, 15, 1], [9, 25, 1], [14, 42, 2], [32, 72, 8], [30, 76, 11], [43, 81, 15], [35, 74, 17], [47, 84, 23], [45, 69, 17], [26, 41, 9], [13, 16, 6]],
  },

  // branch: direction from the center; km: approximate distance to the center.
  areas: {
    center: { name: "Khu trung tâm", branch: "center", km: 0 },
    south: { name: "Đèo Prenn, hồ Tuyền Lâm", branch: "south", km: 6 },
    southFar: { name: "Phía nam, xa trung tâm", branch: "southFar", km: 35 },
    east: { name: "Trại Mát", branch: "east", km: 8 },
    eastFar: { name: "Cầu Đất", branch: "east", km: 25 },
    northNear: { name: "Thung lũng Tình Yêu", branch: "north", km: 5 },
    north: { name: "Lang Biang", branch: "north", km: 12 },
    northFar: { name: "Suối Vàng, Lạc Dương", branch: "north", km: 20 },
    west: { name: "Vạn Thành", branch: "west", km: 6 },
    westFar: { name: "Tà Nung", branch: "west", km: 16 },
  },
  // The first line that matches "name, address" wins.
  areaRules: [
    [/samten|đơn dương|milk farm/i, "southFar"],
    [/cầu đất|xuân trường, |đất làng|trạm hành|nhiên farm|săn mây/i, "eastFar"],
    [/linh phước|trại mát|phường 1[12]\b|p\.? ?1[12]\b|hòn bồ|sunny farm|xuân trường/i, "east"],
    [/zoodoo|cù lần|suối vàng|thung lũng vàng|ankroet|cô đơn|dalat camp|đan kia, xã/i, "northFar"],
    [/tình yêu|mộng mơ|mai anh đào|\bxq\b|phường [78]\b|p\.? ?[78]\b/i, "northNear"],
    [/lang ?bian|puppy|xã lát|đa phú|lạc dương/i, "north"],
    [/tà nung|mongo|mê linh|god valley|florest|măng lin/i, "westFar"],
    [/fresh garden|vạn thành|fairytale|lạc tiên giới|cam ly/i, "west"],
    [/datanla|prenn|pren\b|tuyền lâm|trúc lâm|robin|suối tía|điêu khắc|lululola|cáp treo|an sơn|hoa hồng|đà lạt view/i, "south"],
    [/phường (0?[1-6]|9|10)\b|p\.? ?(0?[1-6]|9|10)\b|xuân hương|lâm viên|crazy|nhà thờ|dinh (i|1|3|b)|bảo tàng|sinh học|ga (xe lửa )?đà lạt|chợ|vườn hoa thành phố|domaine|dốc nhà làng|lumiere|hòa bình/i, "center"],
  ],

  // [label on the form, pattern in the place name, place kind if limited to one]
  tags: {
    nature: ["Hồ, thác, đồi núi", /hồ |thác|đồi|núi|lang ?bian|suối|rừng|chè|tuyền lâm|hòn bồ/i],
    flowers: ["Vườn hoa", /vườn hoa|fresh garden|làng hoa|florest|hoa /i],
    history: ["Kiến trúc, lịch sử", /ga (xe lửa )?đà lạt|dinh |crazy|nhà thờ|cao đẳng|bảo tàng|ankroet/i],
    spiritual: ["Chùa, nhà thờ", /chùa|thiền viện|samten|nhà thờ|chủng viện/i],
    art: ["Bảo tàng, nghệ thuật", /bảo tàng|xq|lumiere|bích họa|điêu khắc|sinh học/i],
    play: ["Trò chơi, thú cưng", /datanla|mongo|puppy|zoodoo|kids|cù lần|tình yêu|mộng mơ/i],
    hotpot: ["Lẩu", /lẩu/i, "food"],
    grill: ["Đồ nướng", /^(?!.*bánh tráng).*(nướng|bbq)/i, "food"],
    noodle: ["Bún, phở, mì", /bún|phở |mì quảng|mì tàu|mỳ |miến|hủ tiếu|bánh canh/i, "food"],
    rice: ["Cơm", /cơm/i, "food"],
    cake: ["Bánh căn, bánh mì, bánh ướt", /bánh (căn|mì|ướt|bèo|tráng|xèo|bột)|xíu mại/i, "food"],
    seafood: ["Cá tầm, ốc", /cá tầm|(^|\s)ốc\s|hải sản|ghẹ/i, "food"],
    veggie: ["Món chay", /chay|vegan|vegetarian/i, "food"],
    viewCafe: ["Cà phê ngắm mây, đồi", /mây|đồi|view|hoàng hôn|panorama|sunset/i, "cafe"],
    gardenCafe: ["Cà phê vườn, rừng", /vườn|garden|rừng|suối|farm/i, "cafe"],
  },

  // Suggested stay in minutes; the first match wins, 60 if none match.
  stay: [
    [/lang ?bian|tình yêu|samten|zoodoo/i, 150],
    [/datanla|cù lần|fresh garden|mongo|puppy|mộng mơ|cầu đất/i, 100],
    [/nhà thờ|quảng trường|làng hoa/i, 35],
  ],
  meals: {
    breakfast: /bánh căn|bánh mì|xíu mại|bún bò|phở|mì quảng|mỳ quảng|bánh canh|hủ tiếu|cối xay gió/i,
    main: /lẩu|nướng|cơm|nem|bánh ướt|quán gỗ|nhà hàng|tao ngộ|miến gà|bếp|ốc|sườn|gà|bò/i,
    notMain: /bánh tráng|bánh căn|bánh mì|xíu mại|kem|sữa/i,
  },
  veggie: /chay|vegan|vegetarian/i,
  // Dish types read from the place name; the planner avoids repeating a type within a day.
  dishes: {
    lau: /lẩu/i, nuong: /nướng|bbq/i, com: /cơm/i, bun: /bún/i, pho: /phở /i, mi: /mì quảng|mì tàu|tiệm mì|mì trộn|mì hoành|mỳ /i,
    banhcanh: /bánh canh/i, banhuot: /bánh ướt/i, banhcan: /bánh căn/i, banhmi: /bánh mì|xíu mại/i, nem: /nem /i, mien: /miến/i, oc: /(^|\s)ốc\s/i,
  },
  evening: /chợ đêm/i,

  // Free entry according to merperle.vn (2026-08-04) and letsflytravel.vn (2026-08-16).
  free: /hồ xuân hương|quảng trường|thiền viện trúc lâm|linh phước|nhà thờ|domaine|chợ/i,

  rates: {
    bus: { label: "Xe khách từ TP.HCM, một chiều", low: 199000, high: 550000, source: VEXERE },
    food: { label: "Ăn uống một ngày", low: 150000, high: 250000, source: VEXERE },
    motorbike: { label: "Thuê xe máy một ngày", low: 90000, high: 180000, source: VEXERE },
    taxiKm: { label: "Taxi một km", low: 15000, high: 15000, source: FINHAY },
    rooms: {
      dorm: { label: "Giường dorm", per: "person", low: 180000, high: 300000, source: VEXERE },
      homestay: { label: "Homestay, phòng đôi bình dân", per: "room", low: 350000, high: 500000, source: VEXERE },
      hotel: { label: "Khách sạn phổ thông", per: "room", low: 500000, high: 800000, source: VEXERE },
    },
  },
};
