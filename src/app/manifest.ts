import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Kissa Ghar — AI Animated Story Studio",
    short_name: "Kissa Ghar",
    description:
      "Plan, generate, refine, and export AI animated short videos with a local-first desktop studio experience.",
    start_url: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#080712",
    theme_color: "#090814",
    categories: ["multimedia", "video", "productivity"],
    icons: [
      {
        src: "/icon.png",
        sizes: "256x256",
        type: "image/png",
      },
      {
        src: "/apple-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
      {
        src: "/brand/app-icon.png",
        sizes: "256x256",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
