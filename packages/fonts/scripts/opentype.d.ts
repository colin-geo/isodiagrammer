/** The small part of opentype.js the build script uses (the package ships no types). */
declare module "opentype.js" {
  export interface Glyph {
    index: number;
    name: string | undefined;
    unicode: number | undefined;
    unicodes: number[];
    advanceWidth: number | undefined;
  }
  export interface Font {
    unitsPerEm: number;
    ascender: number;
    descender: number;
    names: { fullName?: { en?: string }; version?: { en?: string } };
    glyphs: { length: number; get(index: number): Glyph };
    charToGlyph(char: string): Glyph;
    hasChar(char: string): boolean;
  }
  export function parse(buffer: ArrayBuffer): Font;
}
