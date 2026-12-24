// Cities available on the site. The first entry is the default.
export const CITIES = {
  dalat: { name: "Đà Lạt", load: () => import("./dalat.js") },
  nhatrang: { name: "Nha Trang", load: () => import("./nhatrang.js") },
};
