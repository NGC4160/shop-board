import { Inter, JetBrains_Mono, Source_Serif_4 } from "next/font/google";

// The automatic fallback is built on Arial or Times, so it is off and the
// system stacks in ngc-theme.css take over while a font loads.
const inter = Inter({
  variable: "--ngc-font-inter",
  subsets: ["latin"],
  display: "swap",
  adjustFontFallback: false,
});

const mono = JetBrains_Mono({
  variable: "--ngc-font-jetbrains",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
  adjustFontFallback: false,
});

// Only for long document paragraphs. Not preloaded, so app screens never fetch it.
const serif = Source_Serif_4({
  variable: "--ngc-font-source-serif",
  subsets: ["latin"],
  display: "swap",
  adjustFontFallback: false,
  preload: false,
});

/** Put on the same element as the `ngc-theme` class. */
export const ngcFontVariables = `${inter.variable} ${mono.variable} ${serif.variable}`;
