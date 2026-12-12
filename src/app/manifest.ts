import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Alco Helper",
    short_name: "Alco Helper",
    start_url: "/",
    display: "standalone",
    lang: "ru",
    theme_color: "#124737",
    background_color: "#124737",
    icons: [192, 512].map((size) => ({ src: "/app-" + size + ".png", type: "image/png", sizes: size + "x" + size })),
    shortcuts: [
      { name: "Мой бар", url: "/inventory" },
      { name: "Покупки", url: "/shopping" },
      { name: "Рецепты", url: "/saved" },
    ],
  };
}
