// Everything specific to Sài Gòn. It only has "Tìm một chỗ" (planner: false in index.js), so what the planner needs is left out.
// See dalat.js for what each field means.

export default {
  id: "saigon",
  name: "Sài Gòn",

  theme: {
    icon: "buildings",
    pine: "#1E2B4D",
    mist: "#E9ECF3",
    wall: "#E2B07A",
    accent: (month) => (month <= 4 || month === 12 ? "#D9912B" : "#2F7F95"), // dry season, rainy season
    dusk: "#22406B",
    photo: {
      src: "cities/saigon.webp",
      small: "cities/saigon-small.webp",
      by: "Radek Kucharski",
      from: "Wikimedia Commons",
      page: "https://commons.wikimedia.org/wiki/File:Saigon_at_Blue_Hour.jpg",
      licence: { name: "CC BY 2.0, đã cắt ảnh", url: "https://creativecommons.org/licenses/by/2.0" },
    },
  },

  // The districts from before July 2025, which people and addresses still use. The data names the district of each place.
  areas: {
    q1: { name: "Quận 1" },
    q3: { name: "Quận 3" },
    q4: { name: "Quận 4" },
    q5: { name: "Quận 5" },
    q6: { name: "Quận 6" },
    q7: { name: "Quận 7, Nhà Bè" },
    q8: { name: "Quận 8" },
    q10: { name: "Quận 10" },
    q11: { name: "Quận 11" },
    binhthanh: { name: "Bình Thạnh" },
    phunhuan: { name: "Phú Nhuận" },
    govap: { name: "Gò Vấp" },
    tanbinh: { name: "Tân Bình" },
    tanphu: { name: "Tân Phú, Bình Tân" },
    thuduc: { name: "Thủ Đức" },
  },
  areaRules: [],

  tags: {
    noodle: ["Bún, phở, hủ tiếu", /bún|phở|hủ t(iếu|íu)|bánh canh|miến|(^|\s)m[iìỳ](\s|$)|ramen/i, "food"],
    rice: ["Cơm", /cơm/i, "food"],
    banhmi: ["Bánh mì", /bánh mì/i, "food"],
    hotpot: ["Lẩu", /lẩu/i, "food"],
    grill: ["Đồ nướng", /^(?!.*bánh tráng).*(nướng|bbq)/i, "food"],
    seafood: ["Hải sản, ốc", /hải sản|(^|\s)ốc(\s|$)|seafood|(^|\s)(cua|ghẹ|tôm)(\s|$)/i, "food"],
    snack: ["Ăn vặt", /ăn vặt|bánh tráng|gỏi cuốn|cá viên|xiên|phá lấu|bột chiên|trứng cút|hột vịt|há cảo|xôi/i, "food"],
    sweet: ["Chè, kem, bánh ngọt", /(^|\s)(chè|kem)(\s|$)|bánh (ngọt|flan)|tàu hũ|dessert/i, "food"],
    veggie: ["Món chay", /(^|\s)chay(\s|$)|vegan|vegetarian/i, "food"],
    gardenCafe: ["Cà phê vườn", /vườn|garden/i, "cafe"],
    milkTea: ["Trà sữa, trà trái cây", /trà|(^|\s)tea(\s|$)/i, "cafe"],
    history: ["Di tích, bảo tàng", /bảo tàng|di tích|dinh |địa đạo|museum|bưu điện|nhà hát/i, "sight"],
    spiritual: ["Chùa, nhà thờ", /chùa|nhà thờ|đền|miếu|hội quán|tu viện|pagoda|church/i, "sight"],
    market: ["Chợ, mua sắm", /chợ|market|plaza|mall|center|centre|vincom|aeon|takashimaya/i, "sight"],
    park: ["Công viên, phố đi bộ", /công viên|park|phố đi bộ|thảo cầm viên|hồ /i, "sight"],
    play: ["Khu vui chơi", /vui chơi|kid|game|trampoline|suối tiên|đầm sen|bowling|water/i, "sight"],
  },

  stay: [],
  free: /(?!)/, // no ticket prices are known yet
};
