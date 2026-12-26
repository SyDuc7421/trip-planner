// Cities available on the site. The first entry is the default. planner: false means the city only has "Tìm một chỗ".
export const CITIES = {
  dalat: { name: "Đà Lạt", load: () => import("./dalat.js") },
  nhatrang: { name: "Nha Trang", load: () => import("./nhatrang.js") },
  saigon: { name: "Sài Gòn", load: () => import("./saigon.js"), planner: false },
};
