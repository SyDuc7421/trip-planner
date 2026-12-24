// Everything specific to Nha Trang. See dalat.js for what each field means.

const MOMO = { domain: "momo.vn", url: "https://www.momo.vn/blog/dia-diem-du-lich-nha-trang-c101dt870", date: "2026-02-15" };
const BUULONG = { domain: "buulong.com.vn", url: "https://buulong.com.vn/chi-phi-du-lich-nha-trang-tu-tuc.html", date: "2025-12-31" };
const NAMTHIEN = { domain: "namthientravel.com.vn", url: "https://namthientravel.com.vn/du-lich-nha-trang/", date: "2026-07-16" };

export default {
  id: "nhatrang",
  name: "Nha Trang",
  airCon: true, // hot city: offer the air conditioning filter when finding a place to eat or drink

  theme: {
    icon: "sailboat",
    pine: "#123C4A",
    mist: "#E6F0F1",
    wall: "#E3B98F",
    accent: (month) => (month <= 2 ? "#D9822B" : month <= 5 ? "#1E9AA0" : month <= 8 ? "#E0703F" : "#4F7CAC"),
    dusk: "#15506B",
    photo: {
      src: "cities/nhatrang.webp",
      small: "cities/nhatrang-small.webp",
      by: "cloud.shepherd",
      page: "https://commons.wikimedia.org/wiki/File:Nha_Trang,_Vietnam_(24158651103).jpg",
      from: "Wikimedia Commons",
      licence: { name: "CC BY 2.0, đã thu nhỏ và cắt", url: "https://creativecommons.org/licenses/by/2.0/" },
    },
    title: "Đi Nha Trang mấy hôm?",
    intro: "Chọn ngày, có ngay lịch biển, đảo, ăn uống và số tiền cần mang.",
  },

  // Computed from hourly Open-Meteo Historical Weather API data, fetched 2026-12-24.
  rain: {
    lat: 12.24, lng: 109.19,
    months: [[20, 12, 9], [16, 7, 5], [14, 4, 4], [10, 8, 7], [10, 19, 13], [6, 24, 9], [7, 33, 10], [5, 30, 18], [16, 45, 28], [38, 48, 36], [43, 40, 35], [36, 27, 25]],
  },

  // Islands count as the pier area: travel is estimated to the pier, and the boat ride is part of the stay.
  areas: {
    center: { name: "Khu trung tâm", branch: "center", km: 0 },
    north: { name: "Tháp Bà, Hòn Chồng", branch: "north", km: 4 },
    northFar: { name: "Bãi Tiên, Vĩnh Lương", branch: "north", km: 9 },
    bay: { name: "Ninh Hòa, Dốc Lết", branch: "north", km: 45 },
    south: { name: "Vĩnh Nguyên, cảng Cầu Đá", branch: "south", km: 6 },
    islands: { name: "Các đảo, đi từ Cầu Đá", branch: "south", km: 7 },
    west: { name: "Vĩnh Ngọc, suối khoáng nóng", branch: "west", km: 6 },
    westFar: { name: "Khánh Vĩnh, Yang Bay", branch: "west", km: 45 },
    southwest: { name: "Phước Long, Phước Đồng", branch: "southwest", km: 6 },
    airport: { name: "Bãi Dài, Cam Lâm", branch: "airport", km: 20 },
  },
  areaRules: [
    [/yang bay|khánh vĩnh/i, "westFar"],
    [/dốc lết$|dốc lết,|đảo khỉ|hòn lao|hoa lan|hòn hèo|ba hồ|điệp sơn|ninh hòa|suối thạch lâm/i, "bay"],
    [/bãi dài|cam lâm|cam ranh|galina/i, "airport"],
    [/hòn tre|vinwonders|vinpearl|hòn tằm|hòn miễu|hòn một|hòn mun|bãi tranh|mini beach|trí nguyên|tour đảo|tàu ngầm/i, "islands"],
    [/bãi tiên|nhà hát đó|vĩnh lương|đường đệ/i, "northFar"],
    [/i-resort|bùn khoáng tháp bà|suối (khoáng|nước) nóng|vĩnh ngọc|vĩnh hiệp|ngọc hiệp|lương định của|đồng cừu/i, "west"],
    [/trăm trứng|phước đồng|phước long|trường sơn|sông tắc|k98|phong châu|trương hán siêu|hà quang/i, "southwest"],
    [/tháp bà|ponagar|hòn chồng|cô tiên|phạm văn đồng|cù huân|cù lao trung|củ chi|cao văn bé|vĩnh (phước|thọ|hải)|bắc nha trang|2 tháng 4|đường 2\/4|đ\. 2\/4|hai tháng tư|đặng tất|phú xương|tháp bà/i, "north"],
    [/cầu đá|vĩnh nguyên|dã tượng|nguyễn tất thành|(^|, )(15|21|23) trần phú/i, "south"],
    [/chùa long sơn|nhà thờ|chợ (đầm|đêm|xóm mới)|trần phú|trầm hương|yersin|tân lập|lộc thọ|phước (tiến|hòa|hoà|hải)|xương huân|vạn (thạnh|thắng)|phương sài|đại hành/i, "center"],
  ],

  tags: {
    beach: ["Biển, bãi tắm", /biển trần phú|hòn chồng|bãi |dốc lết|beach|hòn tằm/i, "sight"],
    island: ["Đi đảo", /đảo|hòn (tằm|tre|mun)|bãi tranh|vinwonders|vinpearl|trí nguyên/i],
    mudBath: ["Tắm bùn, suối khoáng", /bùn|i-resort|trăm trứng|suối khoáng/i],
    nature: ["Thác, suối, núi", /yang bay|thác|suối|cô tiên|điệp sơn/i, "sight"],
    history: ["Di tích, bảo tàng", /ponagar|bảo tàng|viện hải dương|nhà thờ|tháp /i, "sight"],
    spiritual: ["Chùa, nhà thờ", /chùa|nhà thờ|ponagar/i],
    market: ["Chợ, mua sắm", /chợ|harbour|center|plaza|gold coast/i],
    play: ["Công viên, thú", /vinwonders|đảo khỉ|yang bay|thủy cung|kids|galaxy/i],
    seafood: ["Hải sản, ốc", /hải sản|(^|\s)ốc\s|seafood|thanh sương|bờ kè|hạnh xuân/i, "food"],
    noodle: ["Bún cá, bánh canh, phở", /bún|phở|bánh canh|mì |hai cá/i, "food"],
    grill: ["Nem nướng, bò nướng", /nướng|lạc cảnh/i, "food"],
    cake: ["Bánh căn, bánh xèo, bánh mì", /bánh (căn|xèo|mì|bèo|ướt|cuốn)/i, "food"],
    rice: ["Cơm", /cơm/i, "food"],
    veggie: ["Món chay", /chay|vegan|vegetarian/i, "food"],
    seaCafe: ["Cà phê gần biển", /hòn chồng|sailing|beach|biển|sea |ocean/i, "cafe"],
    gardenCafe: ["Cà phê vườn", /vườn|garden|rainforest|jungle|busa park/i, "cafe"],
  },

  // Boat or cable car included for the islands.
  stay: [
    [/vinwonders/i, 480],
    [/yang bay|dốc lết|đảo khỉ|hòn tằm|tour đảo|đảo hoa lan/i, 330],
    [/bùn|i-resort|trăm trứng/i, 170],
    [/vinpearl harbour|bãi tranh|trí nguyên/i, 150],
    [/viện hải dương/i, 100],
    [/nhà thờ|trầm hương|chùa/i, 40],
  ],
  // Takes most of a day, lunch included. The planner gives these a whole middle day instead of one slot.
  dayTrips: /vinwonders|yang bay|dốc lết|đảo khỉ|hòn tằm|tour đảo|đảo hoa lan/i,
  meals: {
    breakfast: /bún|bánh (canh|căn|mì|ướt|cuốn)|phở|xôi|mì quảng|hai cá|bò né/i,
    main: /hải sản|nướng|cơm|(^|\s)ốc\s|lẩu|seafood|nhà hàng|bún|bánh (canh|xèo)|bờ kè|lạc cảnh|hạnh xuân|gỏi|hai cá/i,
    notMain: /bánh (căn|mì|ướt|cuốn|bèo)|xôi|kem|chè|tàu hũ/i,
  },
  veggie: /chay|vegan|vegetarian/i,
  dishes: {
    haisan: /hải sản|seafood|(^|\s)ốc\s|bờ kè|hạnh xuân/i, nuong: /nướng|lạc cảnh/i, com: /cơm/i, bun: /bún|hai cá/i, pho: /phở /i, mi: /mì quảng/i,
    banhcanh: /bánh canh/i, banhuot: /bánh ướt/i, banhcan: /bánh căn/i, banhmi: /bánh mì/i, banhxeo: /bánh xèo/i, lau: /lẩu/i,
  },
  evening: /chợ đêm|nhà hát đó/i,

  // Free entry according to newlifetravel.vn, finhay.com.vn (2026-04-29) and nhatrangland.org (2026-07-12).
  free: /chùa long sơn|nhà thờ|chợ|biển trần phú|trầm hương/i,

  rates: {
    bus: { label: "Xe khách từ TP.HCM, một chiều", low: 250000, high: 450000, source: NAMTHIEN },
    food: { label: "Ăn uống một ngày", low: 150000, high: 500000, source: BUULONG },
    motorbike: { label: "Thuê xe máy một ngày", low: 100000, high: 180000, source: NAMTHIEN },
    taxiKm: { label: "Taxi một km", low: 15000, high: 20000, source: BUULONG },
    rooms: {
      dorm: { label: "Giường dorm", per: "person", low: 100000, high: 300000, source: MOMO },
      homestay: { label: "Khách sạn 2 sao", per: "room", low: 300000, high: 600000, source: MOMO },
      hotel: { label: "Khách sạn 3 sao", per: "room", low: 600000, high: 1200000, source: MOMO },
    },
  },
};
