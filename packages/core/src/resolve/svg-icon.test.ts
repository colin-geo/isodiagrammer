import { describe, expect, test } from "vitest";
import { parseSvgIcon, scopeIconIds } from "./svg-icon.ts";

const svg = (inner: string, attrs = 'viewBox="0 0 24 24"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${inner}</svg>`;

describe("parseSvgIcon", () => {
  test("Font Awesome style icon is monochrome and recolourable", () => {
    const icon = parseSvgIcon(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 448 512"><!--! FA --><path fill="currentColor" d="M0 0h10v10z"/></svg>`,
    );
    expect(icon).toEqual({
      viewBox: "0 0 448 512",
      body: '<g fill="currentColor"><path fill="currentColor" d="M0 0h10v10z"/></g>',
      monochrome: true,
    });
  });

  test("a single explicit colour becomes currentColor", () => {
    const icon = parseSvgIcon(svg('<path fill="#326CE5" d="M0 0"/><circle fill="#326ce5" r="2"/>'));
    expect(icon?.monochrome).toBe(true);
    expect(icon?.body).not.toContain("326");
    expect(icon?.body.match(/currentColor/g)?.length).toBe(3);
  });

  test("unfilled shapes default to black, so black + one colour is two colours", () => {
    const icon = parseSvgIcon(svg('<path d="M0 0"/><path fill="red" d="M1 1"/>'));
    expect(icon?.monochrome).toBe(false);
    expect(icon?.body).toContain('fill="red"');
  });

  test("stroke-only line icons are monochrome", () => {
    const icon = parseSvgIcon(
      svg('<path d="M4 4h16" stroke="#111" fill="none"/>', 'viewBox="0 0 24 24" fill="none"'),
    );
    expect(icon?.monochrome).toBe(true);
    expect(icon?.body).toBe(
      '<g fill="none"><path d="M4 4h16" stroke="currentColor" fill="none"/></g>',
    );
  });

  test("multi-colour and gradient icons render as-is", () => {
    const multi = parseSvgIcon(svg('<path fill="#f00" d="M0 0"/><path fill="#00f" d="M1 1"/>'));
    expect(multi?.monochrome).toBe(false);
    const grad = parseSvgIcon(
      svg(
        '<defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><rect fill="url(#g)" width="4" height="4"/>',
      ),
    );
    expect(grad?.monochrome).toBe(false);
    expect(grad?.body).toContain('fill="url(#g)"');
  });

  test("monochrome can be forced either way", () => {
    const two = svg('<path fill="#f00" d="M0 0"/><path fill="#00f" d="M1 1"/>');
    expect(parseSvgIcon(two, { monochrome: true })?.monochrome).toBe(true);
    const one = svg('<path fill="#f00" d="M0 0"/>');
    expect(parseSvgIcon(one, { monochrome: false })?.body).toContain('fill="#f00"');
  });

  test("<style> class rules and style attributes are inlined", () => {
    const icon = parseSvgIcon(
      svg(
        '<defs><style>.cls-1{fill:#ff9900;}.cls-2, .cls-3 { fill: #232f3e }</style></defs><path class="cls-1" d="M0 0"/><path class="cls-2" style="opacity:.5;font-size:3px" d="M1 1"/>',
      ),
    );
    expect(icon?.body).toBe(
      '<path d="M0 0" fill="#ff9900"/><path d="M1 1" fill="#232f3e" opacity=".5"/>',
    );
    expect(icon?.monochrome).toBe(false);
  });

  test("ids nothing refers to are dropped", () => {
    const icon = parseSvgIcon(
      svg(
        '<g id="layer1"><path id="path3055" d="M0 0" fill="url(#g)"/></g><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient>',
      ),
    );
    expect(icon?.body).toBe(
      '<g><path d="M0 0" fill="url(#g)"/></g><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient>',
    );
  });

  test("width/height stand in for a missing viewBox", () => {
    expect(parseSvgIcon(svg('<path d="M0 0"/>', 'width="32px" height="16"'))?.viewBox).toBe(
      "0 0 32 16",
    );
  });

  describe("sanitising", () => {
    test("scripts, handlers, foreign content and editor metadata are dropped", () => {
      const icon = parseSvgIcon(
        svg(
          `<script>alert(1)</script><foreignObject><div>x</div></foreignObject>` +
            `<metadata><rdf:RDF/></metadata><sodipodi:namedview/><title>t</title>` +
            `<path d="M0 0" onclick="alert(1)" onload="x()"/>` +
            `<a href="javascript:alert(1)"><path d="M2 2"/></a><text>hi</text>`,
        ),
      );
      expect(icon?.body).toBe('<g fill="currentColor"><path d="M0 0"/></g>');
    });

    test("external references are dropped; local ones kept", () => {
      const icon = parseSvgIcon(
        svg(
          `<use href="https://evil.example/x.svg#a"/><use xlink:href="#p"/>` +
            `<path id="p" d="M0 0" fill="url(https://evil.example/#g)" style="fill:url(javascript:x)"/>` +
            `<image href="https://evil.example/x.png"/><image href="data:image/svg+xml;base64,AAAA"/>` +
            `<image href="data:image/png;base64,iVBORw0KGgo=" width="4" height="4"/>`,
        ),
      );
      expect(icon?.body).toBe(
        '<use href="#p"/><path id="p" d="M0 0"/><image href="data:image/png;base64,iVBORw0KGgo=" width="4" height="4"/>',
      );
    });

    test("attribute values are re-escaped", () => {
      const icon = parseSvgIcon(svg(`<path d="M0 0&quot; onload=&quot;x" />`));
      expect(icon?.body).toContain('d="M0 0&quot; onload=&quot;x"');
      expect(icon?.body).not.toContain(' onload="');
    });

    test("entity declarations and malformed markup are rejected", () => {
      expect(
        parseSvgIcon(
          `<!DOCTYPE svg [<!ENTITY x "y">]><svg viewBox="0 0 1 1"><path d="&x;"/></svg>`,
        ),
      ).toBeUndefined();
      expect(parseSvgIcon(`<svg viewBox="0 0 1 1"><path d="M0 0"></svg>`)).toBeUndefined();
      expect(parseSvgIcon(`<svg viewBox="0 0 1 1"><path d="M0 0" <x></svg>`)).toBeUndefined();
      expect(parseSvgIcon("not svg")).toBeUndefined();
      expect(parseSvgIcon(svg(""))).toBeUndefined();
    });
  });
});

test("scopeIconIds prefixes ids and their references", () => {
  const body =
    '<defs><linearGradient id="g"><stop offset="0"/></linearGradient></defs><path id="p" fill="url(#g)"/><use href="#p"/>';
  expect(scopeIconIds(body, "icon-3")).toBe(
    '<defs><linearGradient id="icon-3-g"><stop offset="0"/></linearGradient></defs><path id="icon-3-p" fill="url(#icon-3-g)"/><use href="#icon-3-p"/>',
  );
  expect(scopeIconIds('<path d="M0 0"/>', "icon-0")).toBe('<path d="M0 0"/>');
});
