import JSZip from "jszip";
import type { PDFDocumentProxy } from "pdfjs-dist";

export interface SlideTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  fontSizePt?: number;
  colorHex?: string;
}

export interface SlideParagraph {
  align: "left" | "center" | "right";
  bullet?: string;
  runs: SlideTextRun[];
}

export type SlideElement =
  | {
      kind: "shape";
      id: string;
      xPct: number;
      yPct: number;
      wPct: number;
      hPct: number;
      fillHex?: string;
      borderHex?: string;
      imageSrc?: string;
      valign?: "top" | "middle" | "bottom";
      paragraphs: SlideParagraph[];
      isTitleHint?: boolean;
    }
  | {
      kind: "image";
      id: string;
      xPct: number;
      yPct: number;
      wPct: number;
      hPct: number;
      src: string;
    }
  | {
      kind: "table";
      id: string;
      xPct: number;
      yPct: number;
      wPct: number;
      hPct: number;
      colWidthsPct?: number[];
      rows: string[][];
    };

export interface ParsedSlide {
  slideNumber: number;
  backgroundHex: string;
  backgroundImageSrc?: string;
  elements: SlideElement[];
  speakerNotes: string;
  plainText: string;
}

export interface ParsedSlideDeck {
  sourceFormat: "pptx" | "ppt";
  aspectRatio: number;
  slides: ParsedSlide[];
  objectUrls: string[];
  cleanup: () => void;
}

interface EmuBox {
  x: number;
  y: number;
  cx: number;
  cy: number;
}

interface PlaceholderTemplate {
  box?: EmuBox;
  defaultFontSizePt?: number;
  defaultColorHex?: string;
  defaultBold?: boolean;
  defaultAlign?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
}

const DEFAULT_SLIDE_W_EMU = 12192000;
const DEFAULT_SLIDE_H_EMU = 6858000;

function firstByLocal(parent: Element | Document, localName: string): Element | null {
  const all = parent.getElementsByTagName("*");
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === localName) return all[i];
  }
  return null;
}

function childrenByLocal(parent: Element, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.localName === localName) out.push(child);
  }
  return out;
}

function directChildByLocal(parent: Element, localName: string): Element | null {
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.localName === localName) return child;
  }
  return null;
}

function applyColorMod(hex: string, colorNode: Element): string {
  let r = parseInt(hex.slice(1, 3), 16);
  let g = parseInt(hex.slice(3, 5), 16);
  let b = parseInt(hex.slice(5, 7), 16);

  const lumMod = directChildByLocal(colorNode, "lumMod");
  const lumOff = directChildByLocal(colorNode, "lumOff");
  const tint = directChildByLocal(colorNode, "tint");
  const shade = directChildByLocal(colorNode, "shade");

  if (tint) {
    const pct = Number(tint.getAttribute("val") || 100000) / 100000;
    r = Math.round(r * pct + 255 * (1 - pct));
    g = Math.round(g * pct + 255 * (1 - pct));
    b = Math.round(b * pct + 255 * (1 - pct));
  }
  if (shade) {
    const pct = Number(shade.getAttribute("val") || 100000) / 100000;
    r = Math.round(r * pct);
    g = Math.round(g * pct);
    b = Math.round(b * pct);
  }
  if (lumMod || lumOff) {
    const mod = lumMod ? Number(lumMod.getAttribute("val") || 100000) / 100000 : 1;
    const off = lumOff ? (Number(lumOff.getAttribute("val") || 0) / 100000) * 255 : 0;
    r = Math.round(r * mod + off);
    g = Math.round(g * mod + off);
    b = Math.round(b * mod + off);
  }

  const clamp = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0");
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

function resolveColorFromNode(
  fillParent: Element | null,
  themeColors: Record<string, string>
): string | undefined {
  if (!fillParent) return undefined;
  const srgb = firstByLocal(fillParent, "srgbClr");
  if (srgb) {
    const val = srgb.getAttribute("val");
    if (val && /^[0-9a-fA-F]{6}$/.test(val)) {
      return applyColorMod(`#${val}`, srgb);
    }
  }
  const scheme = firstByLocal(fillParent, "schemeClr");
  if (scheme) {
    const key = scheme.getAttribute("val") || "";
    const mapped = themeColors[key];
    if (mapped) return applyColorMod(mapped, scheme);
  }
  const sysClr = firstByLocal(fillParent, "sysClr");
  if (sysClr) {
    const val = sysClr.getAttribute("lastClr");
    if (val && /^[0-9a-fA-F]{6}$/.test(val)) return `#${val}`;
  }
  return undefined;
}

function parseThemeColors(themeXml: string | null): Record<string, string> {
  const map: Record<string, string> = {
    dk1: "#0F172A",
    tx1: "#0F172A",
    lt1: "#FFFFFF",
    bg1: "#FFFFFF",
    dk2: "#1E293B",
    tx2: "#334155",
    lt2: "#F1F5F9",
    bg2: "#F8FAFC",
    accent1: "#2563EB",
    accent2: "#7C3AED",
    accent3: "#059669",
    accent4: "#D97706",
    accent5: "#DC2626",
    accent6: "#0891B2",
  };
  if (!themeXml) return map;

  try {
    const doc = new DOMParser().parseFromString(themeXml, "application/xml");
    const clrScheme = firstByLocal(doc, "clrScheme");
    if (!clrScheme) return map;
    for (let i = 0; i < clrScheme.children.length; i++) {
      const node = clrScheme.children[i];
      const name = node.localName;
      const srgb = firstByLocal(node, "srgbClr");
      const sysClr = firstByLocal(node, "sysClr");
      const hex = srgb?.getAttribute("val") || sysClr?.getAttribute("lastClr");
      if (hex && /^[0-9a-fA-F]{6}$/.test(hex)) {
        map[name] = `#${hex}`;
      }
    }
    map.tx1 = map.dk1 || map.tx1;
    map.bg1 = map.lt1 || map.bg1;
    map.tx2 = map.dk2 || map.tx2;
    map.bg2 = map.lt2 || map.bg2;
  } catch {
    // ignore malformed theme
  }
  return map;
}

function normalizeZipPath(baseFile: string, relativeTarget: string): string {
  const cleanTarget = relativeTarget.replace(/\\/g, "/");
  if (cleanTarget.startsWith("/")) return cleanTarget.replace(/^\/+/, "");
  const parts = baseFile.split("/").slice(0, -1);
  for (const seg of cleanTarget.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

function relsPathForXml(xmlPath: string): string {
  const idx = xmlPath.lastIndexOf("/");
  if (idx === -1) return `_rels/${xmlPath}.rels`;
  const dir = xmlPath.slice(0, idx);
  const file = xmlPath.slice(idx + 1);
  return `${dir}/_rels/${file}.rels`;
}

function parseRelsMap(relsXml: string | null, ownerPath: string): Record<string, string> {
  const rels: Record<string, string> = {};
  if (!relsXml) return rels;
  try {
    const doc = new DOMParser().parseFromString(relsXml, "application/xml");
    const nodes = doc.getElementsByTagName("*");
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.localName === "Relationship") {
        const id = n.getAttribute("Id");
        const target = n.getAttribute("Target");
        if (id && target) {
          rels[id] = normalizeZipPath(ownerPath, target);
        }
      }
    }
  } catch {
    // ignore
  }
  return rels;
}

function readXfrmBox(xfrm: Element | null): EmuBox | undefined {
  if (!xfrm) return undefined;
  const off = directChildByLocal(xfrm, "off");
  const ext = directChildByLocal(xfrm, "ext");
  if (!off && !ext) return undefined;
  const x = Number(off?.getAttribute("x") || 0);
  const y = Number(off?.getAttribute("y") || 0);
  const cx = Number(ext?.getAttribute("cx") || 0);
  const cy = Number(ext?.getAttribute("cy") || 0);
  if (cx <= 0 && cy <= 0) return undefined;
  return { x, y, cx, cy };
}

function mapPlaceholderKey(type: string, idx: string): string[] {
  const keys: string[] = [];
  if (type && idx) keys.push(`${type}:${idx}`);
  if (type) keys.push(`type:${type}`);
  if (idx) keys.push(`idx:${idx}`);
  return keys;
}

function extractPlaceholderTemplates(
  doc: Document | null,
  themeColors: Record<string, string>
): Map<string, PlaceholderTemplate> {
  const map = new Map<string, PlaceholderTemplate>();
  if (!doc) return map;

  const spNodes = doc.getElementsByTagName("*");
  for (let i = 0; i < spNodes.length; i++) {
    const sp = spNodes[i];
    if (sp.localName !== "sp") continue;
    const nvSpPr = directChildByLocal(sp, "nvSpPr");
    const ph = nvSpPr ? firstByLocal(nvSpPr, "ph") : null;
    if (!ph) continue;

    const phType = ph.getAttribute("type") || "";
    const phIdx = ph.getAttribute("idx") || "";
    const spPr = directChildByLocal(sp, "spPr");
    const xfrm = spPr ? directChildByLocal(spPr, "xfrm") : null;
    const box = readXfrmBox(xfrm);

    const txBody = directChildByLocal(sp, "txBody");
    const bodyPr = txBody ? directChildByLocal(txBody, "bodyPr") : null;
    const anchor = bodyPr?.getAttribute("anchor");
    const valign = anchor === "ctr" ? "middle" : anchor === "b" ? "bottom" : undefined;

    const lstStyle = txBody ? directChildByLocal(txBody, "lstStyle") : null;
    const lvl1 = lstStyle ? directChildByLocal(lstStyle, "lvl1pPr") : null;
    const defRPr =
      (lvl1 ? directChildByLocal(lvl1, "defRPr") : null) ||
      (txBody ? firstByLocal(txBody, "defRPr") : null) ||
      (txBody ? firstByLocal(txBody, "rPr") : null);

    const sz = defRPr?.getAttribute("sz");
    const boldAttr = defRPr?.getAttribute("b");
    const solidFill = defRPr ? directChildByLocal(defRPr, "solidFill") : null;
    const colorHex = resolveColorFromNode(solidFill, themeColors);
    const algn = lvl1?.getAttribute("algn");
    const defaultAlign = algn === "ctr" ? "center" : algn === "r" ? "right" : undefined;

    const tpl: PlaceholderTemplate = {
      box,
      defaultFontSizePt: sz ? Math.round(Number(sz) / 100) : undefined,
      defaultColorHex: colorHex,
      defaultBold: boldAttr === "1" || boldAttr === "true" ? true : undefined,
      defaultAlign,
      valign,
    };

    for (const k of mapPlaceholderKey(phType, phIdx)) {
      if (!map.has(k)) map.set(k, tpl);
    }
  }

  return map;
}

function mergePlaceholderMaps(
  layoutMap: Map<string, PlaceholderTemplate>,
  masterMap: Map<string, PlaceholderTemplate>
): Map<string, PlaceholderTemplate> {
  const merged = new Map<string, PlaceholderTemplate>();
  const allKeys = new Set([...masterMap.keys(), ...layoutMap.keys()]);
  for (const k of allKeys) {
    const m = masterMap.get(k);
    const l = layoutMap.get(k);
    merged.set(k, {
      box: l?.box || m?.box,
      defaultFontSizePt: l?.defaultFontSizePt ?? m?.defaultFontSizePt,
      defaultColorHex: l?.defaultColorHex ?? m?.defaultColorHex,
      defaultBold: l?.defaultBold ?? m?.defaultBold,
      defaultAlign: l?.defaultAlign ?? m?.defaultAlign,
      valign: l?.valign ?? m?.valign,
    });
  }
  return merged;
}

function isLuminanceDark(hex: string): boolean {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.45;
}

function extractParagraphs(
  txBody: Element | null,
  themeColors: Record<string, string>,
  defaults?: {
    fontSizePt?: number;
    colorHex?: string;
    bold?: boolean;
    align?: "left" | "center" | "right";
  }
): SlideParagraph[] {
  if (!txBody) return [];
  const pNodes = childrenByLocal(txBody, "p");
  const out: SlideParagraph[] = [];

  for (const pNode of pNodes) {
    const pPr = directChildByLocal(pNode, "pPr");
    const algn = pPr?.getAttribute("algn");
    const align: SlideParagraph["align"] =
      algn === "ctr"
        ? "center"
        : algn === "r"
          ? "right"
          : algn === "l"
            ? "left"
            : defaults?.align || "left";

    const buChar = pPr ? directChildByLocal(pPr, "buChar")?.getAttribute("char") : null;
    const buAuto = pPr ? directChildByLocal(pPr, "buAutoNum") : null;
    const buNone = pPr ? directChildByLocal(pPr, "buNone") : null;
    const lvl = Number(pPr?.getAttribute("lvl") || 0);
    let bullet: string | undefined;
    if (!buNone && (buChar || buAuto || lvl > 0)) {
      bullet = buAuto ? "•" : buChar && buChar.length <= 2 ? buChar : "•";
    }

    const runs: SlideTextRun[] = [];
    for (let i = 0; i < pNode.children.length; i++) {
      const child = pNode.children[i];
      if (child.localName === "r") {
        const rPr = directChildByLocal(child, "rPr");
        const tNode = directChildByLocal(child, "t");
        const txt = tNode?.textContent ?? "";
        if (!txt) continue;
        const szAttr = rPr?.getAttribute("sz");
        const boldAttr = rPr?.getAttribute("b");
        const italAttr = rPr?.getAttribute("i");
        const solidFill = rPr ? directChildByLocal(rPr, "solidFill") : null;
        runs.push({
          text: txt,
          bold:
            boldAttr !== null
              ? boldAttr === "1" || boldAttr === "true"
              : defaults?.bold,
          italic: italAttr === "1" || italAttr === "true",
          fontSizePt: szAttr
            ? Math.round(Number(szAttr) / 100)
            : defaults?.fontSizePt,
          colorHex: resolveColorFromNode(solidFill, themeColors) || defaults?.colorHex,
        });
      } else if (child.localName === "br") {
        runs.push({ text: "\n" });
      } else if (child.localName === "fld") {
        const tNode = directChildByLocal(child, "t");
        if (tNode?.textContent) {
          runs.push({
            text: tNode.textContent,
            fontSizePt: defaults?.fontSizePt,
            colorHex: defaults?.colorHex,
          });
        }
      }
    }

    if (runs.some((r) => r.text.trim().length > 0)) {
      out.push({ align, bullet, runs });
    }
  }

  return out;
}

interface CoordTransform {
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
}

function toSlidePctBox(
  rawBox: EmuBox,
  slideW: number,
  slideH: number,
  transform: CoordTransform
): { xPct: number; yPct: number; wPct: number; hPct: number } {
  const realX = transform.offsetX + rawBox.x * transform.scaleX;
  const realY = transform.offsetY + rawBox.y * transform.scaleY;
  const realCx = rawBox.cx * transform.scaleX;
  const realCy = rawBox.cy * transform.scaleY;

  return {
    xPct: Math.max(-5, Math.min(96, (realX / slideW) * 100)),
    yPct: Math.max(-5, Math.min(96, (realY / slideH) * 100)),
    wPct: Math.max(3, Math.min(100, (realCx / slideW) * 100)),
    hPct: Math.max(3, Math.min(100, (realCy / slideH) * 100)),
  };
}

function inferImageMime(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".bmp")) return "image/bmp";
  return "application/octet-stream";
}

function collectShapeTreeElements(
  treeNode: Element,
  slideW: number,
  slideH: number,
  themeColors: Record<string, string>,
  rels: Record<string, string>,
  mediaUrlMap: Map<string, string>,
  phMap: Map<string, PlaceholderTemplate>,
  isDarkBackground: boolean,
  elements: SlideElement[],
  seed: { idx: number },
  transform: CoordTransform
) {
  let fallbackBodyIdx = 0;

  for (let i = 0; i < treeNode.children.length; i++) {
    const child = treeNode.children[i];
    const elId = `el-${++seed.idx}`;

    if (child.localName === "sp") {
      const nvSpPr = directChildByLocal(child, "nvSpPr");
      const ph = nvSpPr ? firstByLocal(nvSpPr, "ph") : null;
      const phType = ph?.getAttribute("type") || "";
      const phIdx = ph?.getAttribute("idx") || "";
      const isTitleHint = phType === "title" || phType === "ctrTitle" || phType === "subTitle";

      // Resolve inherited placeholder template from layout / master
      let inheritedPh: PlaceholderTemplate | undefined;
      for (const k of mapPlaceholderKey(phType, phIdx)) {
        const match = phMap.get(k);
        if (match) {
          inheritedPh = match;
          break;
        }
      }

      const spPr = directChildByLocal(child, "spPr");
      const xfrm = spPr ? directChildByLocal(spPr, "xfrm") : null;
      const ownBox = readXfrmBox(xfrm);

      let pctBox: { xPct: number; yPct: number; wPct: number; hPct: number };
      if (ownBox) {
        pctBox = toSlidePctBox(ownBox, slideW, slideH, transform);
      } else if (inheritedPh?.box) {
        pctBox = toSlidePctBox(inheritedPh.box, slideW, slideH, transform);
      } else if (phType === "sldNum" || phType === "dt" || phType === "ftr") {
        pctBox = {
          xPct: phType === "sldNum" ? 85 : phType === "ftr" ? 30 : 5,
          yPct: 92,
          wPct: phType === "ftr" ? 45 : 14,
          hPct: 6,
        };
      } else if (isTitleHint) {
        pctBox = { xPct: 5, yPct: 5, wPct: 90, hPct: 16 };
      } else {
        const offsetStep = fallbackBodyIdx * 12;
        fallbackBodyIdx += 1;
        pctBox = {
          xPct: 5,
          yPct: Math.min(72, 23 + offsetStep),
          wPct: 90,
          hPct: 68,
        };
      }

      const solidFill = spPr ? directChildByLocal(spPr, "solidFill") : null;
      const fillHex = resolveColorFromNode(solidFill, themeColors);
      const ln = spPr ? directChildByLocal(spPr, "ln") : null;
      const borderHex = ln
        ? resolveColorFromNode(directChildByLocal(ln, "solidFill"), themeColors)
        : undefined;

      // Optional image fill on shape (<a:blipFill>)
      const blipFill = spPr ? directChildByLocal(spPr, "blipFill") : null;
      const fillBlip = blipFill ? firstByLocal(blipFill, "blip") : null;
      const fillEmbedId =
        fillBlip?.getAttribute("r:embed") ||
        fillBlip?.getAttributeNS(
          "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
          "embed"
        );
      const imageSrc =
        fillEmbedId && rels[fillEmbedId] && mediaUrlMap.has(rels[fillEmbedId])
          ? mediaUrlMap.get(rels[fillEmbedId])
          : undefined;

      const txBody = directChildByLocal(child, "txBody");
      const bodyPr = txBody ? directChildByLocal(txBody, "bodyPr") : null;
      const anchor = bodyPr?.getAttribute("anchor");
      const valign =
        anchor === "ctr"
          ? "middle"
          : anchor === "b"
            ? "bottom"
            : inheritedPh?.valign || "top";

      const shapeIsDark = fillHex ? isLuminanceDark(fillHex) : isDarkBackground;
      const defaultTextColor =
        inheritedPh?.defaultColorHex || (shapeIsDark ? "#F8FAFC" : "#0F172A");

      const paragraphs = extractParagraphs(txBody, themeColors, {
        fontSizePt: inheritedPh?.defaultFontSizePt ?? (isTitleHint ? 28 : 16),
        colorHex: defaultTextColor,
        bold: inheritedPh?.defaultBold ?? (isTitleHint ? true : undefined),
        align: inheritedPh?.defaultAlign,
      });

      if (paragraphs.length > 0 || fillHex || borderHex || imageSrc) {
        elements.push({
          kind: "shape",
          id: elId,
          ...pctBox,
          fillHex,
          borderHex,
          imageSrc,
          valign,
          paragraphs,
          isTitleHint,
        });
      }
    } else if (child.localName === "pic") {
      const spPr = directChildByLocal(child, "spPr");
      const xfrm = spPr ? directChildByLocal(spPr, "xfrm") : null;
      const rawBox = readXfrmBox(xfrm) || {
        x: Math.round(slideW * 0.1),
        y: Math.round(slideH * 0.15),
        cx: Math.round(slideW * 0.8),
        cy: Math.round(slideH * 0.7),
      };
      const box = toSlidePctBox(rawBox, slideW, slideH, transform);
      const blip = firstByLocal(child, "blip");
      const rId =
        blip?.getAttribute("r:embed") ||
        blip?.getAttributeNS(
          "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
          "embed"
        );
      if (rId && rels[rId] && mediaUrlMap.has(rels[rId])) {
        elements.push({
          kind: "image",
          id: elId,
          ...box,
          src: mediaUrlMap.get(rels[rId])!,
        });
      }
    } else if (child.localName === "graphicFrame") {
      const xfrm = directChildByLocal(child, "xfrm");
      const rawBox = readXfrmBox(xfrm) || {
        x: Math.round(slideW * 0.05),
        y: Math.round(slideH * 0.18),
        cx: Math.round(slideW * 0.9),
        cy: Math.round(slideH * 0.7),
      };
      const box = toSlidePctBox(rawBox, slideW, slideH, transform);
      const tbl = firstByLocal(child, "tbl");
      if (tbl) {
        const tblGrid = directChildByLocal(tbl, "tblGrid");
        let colWidthsPct: number[] | undefined;
        if (tblGrid) {
          const cols = childrenByLocal(tblGrid, "gridCol").map((c) => Number(c.getAttribute("w") || 1));
          const sum = cols.reduce((a, b) => a + b, 0);
          if (sum > 0) colWidthsPct = cols.map((w) => (w / sum) * 100);
        }

        const rows: string[][] = [];
        for (const tr of childrenByLocal(tbl, "tr")) {
          const cells: string[] = [];
          for (const tc of childrenByLocal(tr, "tc")) {
            const cellParas = extractParagraphs(directChildByLocal(tc, "txBody"), themeColors);
            cells.push(cellParas.map((p) => p.runs.map((r) => r.text).join("")).join(" ").trim());
          }
          if (cells.length > 0) rows.push(cells);
        }
        if (rows.length > 0) {
          elements.push({
            kind: "table",
            id: elId,
            ...box,
            colWidthsPct,
            rows,
          });
        }
      }
    } else if (child.localName === "grpSp") {
      const grpSpPr = directChildByLocal(child, "grpSpPr");
      const xfrm = grpSpPr ? directChildByLocal(grpSpPr, "xfrm") : null;
      let nextTransform = transform;

      if (xfrm) {
        const off = directChildByLocal(xfrm, "off");
        const ext = directChildByLocal(xfrm, "ext");
        const chOff = directChildByLocal(xfrm, "chOff");
        const chExt = directChildByLocal(xfrm, "chExt");
        const gx = Number(off?.getAttribute("x") || 0);
        const gy = Number(off?.getAttribute("y") || 0);
        const gcx = Number(ext?.getAttribute("cx") || 0);
        const gcy = Number(ext?.getAttribute("cy") || 0);
        const cx0 = Number(chOff?.getAttribute("x") || 0);
        const cy0 = Number(chOff?.getAttribute("y") || 0);
        const ccx = Number(chExt?.getAttribute("cx") || gcx || 1);
        const ccy = Number(chExt?.getAttribute("cy") || gcy || 1);

        if (gcx > 0 && gcy > 0 && ccx > 0 && ccy > 0) {
          const sx = (gcx / ccx) * transform.scaleX;
          const sy = (gcy / ccy) * transform.scaleY;
          nextTransform = {
            scaleX: sx,
            scaleY: sy,
            offsetX: transform.offsetX + gx * transform.scaleX - cx0 * sx,
            offsetY: transform.offsetY + gy * transform.scaleY - cy0 * sy,
          };
        }
      }

      collectShapeTreeElements(
        child,
        slideW,
        slideH,
        themeColors,
        rels,
        mediaUrlMap,
        phMap,
        isDarkBackground,
        elements,
        seed,
        nextTransform
      );
    }
  }
}

/**
 * Fallback parser for legacy binary `.ppt` (OLE2 / PowerPoint Document) files so they render cleanly
 * inside the native STEM Genius Slide Reader with full text search, annotations, TTS audio, and AI support.
 */
function parseLegacyPptDeck(bytes: Uint8Array): ParsedSlideDeck {
  const objectUrls: string[] = [];
  const extractedStrings: string[] = [];

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 0; offset + 8 < bytes.byteLength; offset++) {
    const recType = view.getUint16(offset + 2, true);
    if (recType !== 0x0fa0 && recType !== 0x0fa8) continue;
    const recLen = view.getUint32(offset + 4, true);
    if (recLen === 0 || recLen > 65536 || offset + 8 + recLen > bytes.byteLength) continue;

    const slice = bytes.subarray(offset + 8, offset + 8 + recLen);
    if (recType === 0x0fa0 && recLen % 2 === 0) {
      let decoded = "";
      for (let j = 0; j < slice.length; j += 2) {
        const code = slice[j] | (slice[j + 1] << 8);
        if (code === 13 || code === 11 || code === 10) decoded += "\n";
        else if (code >= 32 && code !== 65535) decoded += String.fromCharCode(code);
      }
      const clean = decoded.replace(/\n{3,}/g, "\n\n").trim();
      if (clean.length > 2 && /[a-zA-Z]{2,}/.test(clean)) {
        extractedStrings.push(clean);
        offset += 7 + recLen;
      }
    } else if (recType === 0x0fa8) {
      let decoded = "";
      let printable = 0;
      for (let j = 0; j < slice.length; j++) {
        const code = slice[j];
        if (code === 13 || code === 11 || code === 10) {
          decoded += "\n";
          printable++;
        } else if (code >= 32 && code <= 126) {
          decoded += String.fromCharCode(code);
          printable++;
        }
      }
      if (printable / Math.max(1, slice.length) > 0.85) {
        const clean = decoded.replace(/\n{3,}/g, "\n\n").trim();
        if (clean.length > 2 && /[a-zA-Z]{2,}/.test(clean)) {
          extractedStrings.push(clean);
          offset += 7 + recLen;
        }
      }
    }
  }

  const embeddedImages: string[] = [];
  for (let i = 0; i + 16 < bytes.byteLength; i++) {
    if (
      bytes[i] === 0x89 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x4e &&
      bytes[i + 3] === 0x47
    ) {
      let end = -1;
      for (let j = i + 8; j + 12 <= Math.min(bytes.byteLength, i + 4_000_000); j++) {
        if (
          bytes[j] === 0x49 &&
          bytes[j + 1] === 0x45 &&
          bytes[j + 2] === 0x4e &&
          bytes[j + 3] === 0x44 &&
          bytes[j + 4] === 0xae &&
          bytes[j + 5] === 0x42 &&
          bytes[j + 6] === 0x60 &&
          bytes[j + 7] === 0x82
        ) {
          end = j + 8;
          break;
        }
      }
      if (end > i + 64) {
        const url = URL.createObjectURL(new Blob([bytes.slice(i, end)], { type: "image/png" }));
        objectUrls.push(url);
        embeddedImages.push(url);
        i = end - 1;
      }
    }
  }

  const deduped = Array.from(new Set(extractedStrings));
  const chunkSize = Math.max(4, Math.min(10, Math.ceil(deduped.length / 12) || 6));
  const slides: ParsedSlide[] = [];

  for (let i = 0; i < Math.max(1, deduped.length); i += chunkSize) {
    const group = deduped.slice(i, i + chunkSize);
    const slideNumber = slides.length + 1;
    const elements: SlideElement[] = [];

    if (group.length > 0) {
      elements.push({
        kind: "shape",
        id: `legacy-title-${slideNumber}`,
        xPct: 5,
        yPct: 7,
        wPct: 90,
        hPct: 16,
        isTitleHint: true,
        paragraphs: [
          {
            align: "left",
            runs: [{ text: group[0], bold: true, fontSizePt: 22, colorHex: "#0F172A" }],
          },
        ],
      });
    }

    const bodyItems = group.slice(1);
    if (bodyItems.length > 0) {
      elements.push({
        kind: "shape",
        id: `legacy-body-${slideNumber}`,
        xPct: 5,
        yPct: 26,
        wPct: embeddedImages[slideNumber - 1] ? 56 : 90,
        hPct: 66,
        paragraphs: bodyItems.flatMap((block) =>
          block.split("\n").map((line) => ({
            align: "left" as const,
            bullet: "•",
            runs: [{ text: line.trim(), fontSizePt: 15, colorHex: "#1E293B" }],
          }))
        ),
      });
    }

    const imgSrc = embeddedImages[slideNumber - 1];
    if (imgSrc) {
      elements.push({
        kind: "image",
        id: `legacy-img-${slideNumber}`,
        xPct: 63,
        yPct: 25,
        wPct: 33,
        hPct: 62,
        src: imgSrc,
      });
    }

    slides.push({
      slideNumber,
      backgroundHex: "#FFFFFF",
      elements,
      speakerNotes: "",
      plainText: group.join("\n"),
    });
  }

  return {
    sourceFormat: "ppt",
    aspectRatio: 16 / 9,
    slides,
    objectUrls,
    cleanup: () => {
      objectUrls.forEach((u) => URL.revokeObjectURL(u));
    },
  };
}

/**
 * Native STEM Genius client-side PowerPoint parser (.pptx OOXML + .ppt fallback)
 * with SlideLayout + SlideMaster placeholder coordinate inheritance and group transforms.
 */
export async function parsePowerPointDeck(bytes: Uint8Array): Promise<ParsedSlideDeck> {
  const isZip =
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;

  if (!isZip) {
    return parseLegacyPptDeck(bytes);
  }

  const zip = await JSZip.loadAsync(bytes);
  const objectUrls: string[] = [];
  const mediaUrlMap = new Map<string, string>();

  const mediaEntries = Object.keys(zip.files).filter(
    (name) => !zip.files[name].dir && name.startsWith("ppt/media/")
  );
  for (const mediaPath of mediaEntries) {
    const ext = mediaPath.toLowerCase();
    if (ext.endsWith(".wmf") || ext.endsWith(".emf")) continue;
    const blob = await zip.file(mediaPath)!.async("blob");
    const typedBlob = new Blob([blob], { type: inferImageMime(mediaPath) });
    const url = URL.createObjectURL(typedBlob);
    objectUrls.push(url);
    mediaUrlMap.set(mediaPath, url);
  }

  const themeXml = zip.file("ppt/theme/theme1.xml")
    ? await zip.file("ppt/theme/theme1.xml")!.async("string")
    : null;
  const themeColors = parseThemeColors(themeXml);

  let slideW = DEFAULT_SLIDE_W_EMU;
  let slideH = DEFAULT_SLIDE_H_EMU;
  let orderedSlidePaths: string[] = [];

  const presXmlFile = zip.file("ppt/presentation.xml");
  const presRelsFile = zip.file("ppt/_rels/presentation.xml.rels");
  if (presXmlFile) {
    const presXml = await presXmlFile.async("string");
    const presDoc = new DOMParser().parseFromString(presXml, "application/xml");
    const sldSz = firstByLocal(presDoc, "sldSz");
    if (sldSz) {
      const cx = Number(sldSz.getAttribute("cx") || 0);
      const cy = Number(sldSz.getAttribute("cy") || 0);
      if (cx > 0 && cy > 0) {
        slideW = cx;
        slideH = cy;
      }
    }

    const presRelsXml = presRelsFile ? await presRelsFile.async("string") : null;
    const presRels = parseRelsMap(presRelsXml, "ppt/presentation.xml");

    const sldIdLst = firstByLocal(presDoc, "sldIdLst");
    if (sldIdLst) {
      for (const sldId of childrenByLocal(sldIdLst, "sldId")) {
        const rId =
          sldId.getAttribute("r:id") ||
          sldId.getAttributeNS(
            "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
            "id"
          );
        if (rId && presRels[rId]) {
          orderedSlidePaths.push(presRels[rId]);
        }
      }
    }
  }

  if (orderedSlidePaths.length === 0) {
    orderedSlidePaths = Object.keys(zip.files)
      .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
        return na - nb;
      });
  }

  // Cache parsed XML documents + rels for layouts & masters
  const xmlDocCache = new Map<string, Document>();
  const relsCache = new Map<string, Record<string, string>>();
  const phMapCache = new Map<string, Map<string, PlaceholderTemplate>>();

  const loadXmlDoc = async (path: string): Promise<Document | null> => {
    if (xmlDocCache.has(path)) return xmlDocCache.get(path)!;
    const file = zip.file(path);
    if (!file) return null;
    const doc = new DOMParser().parseFromString(await file.async("string"), "application/xml");
    xmlDocCache.set(path, doc);
    return doc;
  };

  const loadRels = async (path: string): Promise<Record<string, string>> => {
    if (relsCache.has(path)) return relsCache.get(path)!;
    const rPath = relsPathForXml(path);
    const file = zip.file(rPath);
    const parsed = file ? parseRelsMap(await file.async("string"), path) : {};
    relsCache.set(path, parsed);
    return parsed;
  };

  const getPhMap = async (path: string): Promise<Map<string, PlaceholderTemplate>> => {
    if (phMapCache.has(path)) return phMapCache.get(path)!;
    const doc = await loadXmlDoc(path);
    const map = extractPlaceholderTemplates(doc, themeColors);
    phMapCache.set(path, map);
    return map;
  };

  const resolveBgFromDoc = (
    doc: Document | null,
    rels: Record<string, string>
  ): { hex?: string; imageSrc?: string } => {
    if (!doc) return {};
    const bgNode = firstByLocal(doc, "bg");
    if (!bgNode) return {};
    const bgPr = directChildByLocal(bgNode, "bgPr");
    const bgRef = directChildByLocal(bgNode, "bgRef");
    const hex =
      resolveColorFromNode(bgPr, themeColors) ||
      resolveColorFromNode(bgRef, themeColors);
    let imageSrc: string | undefined;
    if (bgPr) {
      const blipFill = directChildByLocal(bgPr, "blipFill");
      const blip = blipFill ? firstByLocal(blipFill, "blip") : null;
      const rId =
        blip?.getAttribute("r:embed") ||
        blip?.getAttributeNS(
          "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
          "embed"
        );
      if (rId && rels[rId] && mediaUrlMap.has(rels[rId])) {
        imageSrc = mediaUrlMap.get(rels[rId]);
      }
    }
    return { hex, imageSrc };
  };

  const slides: ParsedSlide[] = [];
  const seed = { idx: 0 };

  for (let i = 0; i < orderedSlidePaths.length; i++) {
    const slidePath = orderedSlidePaths[i];
    const slideDoc = await loadXmlDoc(slidePath);
    if (!slideDoc) continue;

    const rels = await loadRels(slidePath);
    const layoutPath = Object.values(rels).find((t) => t.includes("slideLayouts/slideLayout"));
    const layoutDoc = layoutPath ? await loadXmlDoc(layoutPath) : null;
    const layoutRels = layoutPath ? await loadRels(layoutPath) : {};

    const masterPath = Object.values(layoutRels).find((t) => t.includes("slideMasters/slideMaster"));
    const masterDoc = masterPath ? await loadXmlDoc(masterPath) : null;
    const masterRels = masterPath ? await loadRels(masterPath) : {};

    const layoutPh = layoutPath ? await getPhMap(layoutPath) : new Map<string, PlaceholderTemplate>();
    const masterPh = masterPath ? await getPhMap(masterPath) : new Map<string, PlaceholderTemplate>();
    const mergedPh = mergePlaceholderMaps(layoutPh, masterPh);

    const sBg = resolveBgFromDoc(slideDoc, rels);
    const lBg = resolveBgFromDoc(layoutDoc, layoutRels);
    const mBg = resolveBgFromDoc(masterDoc, masterRels);
    const backgroundHex = sBg.hex || lBg.hex || mBg.hex || "#FFFFFF";
    const backgroundImageSrc = sBg.imageSrc || lBg.imageSrc || mBg.imageSrc;
    const isDarkBg = isLuminanceDark(backgroundHex);

    const elements: SlideElement[] = [];
    const spTree = firstByLocal(slideDoc, "spTree");
    if (spTree) {
      collectShapeTreeElements(
        spTree,
        slideW,
        slideH,
        themeColors,
        rels,
        mediaUrlMap,
        mergedPh,
        isDarkBg,
        elements,
        seed,
        { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1 }
      );
    }

    let speakerNotes = "";
    const notesRelTarget = Object.values(rels).find((t) => t.includes("notesSlides/notesSlide"));
    if (notesRelTarget) {
      const notesDoc = await loadXmlDoc(notesRelTarget);
      if (notesDoc) {
        const tNodes = notesDoc.getElementsByTagName("*");
        const parts: string[] = [];
        for (let j = 0; j < tNodes.length; j++) {
          if (tNodes[j].localName === "t" && tNodes[j].textContent?.trim()) {
            parts.push(tNodes[j].textContent!.trim());
          }
        }
        speakerNotes = parts.join(" ").trim();
      }
    }

    const textLines: string[] = [];
    for (const el of elements) {
      if (el.kind === "shape") {
        for (const p of el.paragraphs) {
          const line = p.runs.map((r) => r.text).join("").trim();
          if (line) textLines.push(line);
        }
      } else if (el.kind === "table") {
        for (const row of el.rows) {
          const line = row.filter(Boolean).join(" | ").trim();
          if (line) textLines.push(line);
        }
      }
    }
    if (speakerNotes) textLines.push(`Speaker Notes: ${speakerNotes}`);

    slides.push({
      slideNumber: slides.length + 1,
      backgroundHex,
      backgroundImageSrc,
      elements,
      speakerNotes,
      plainText: textLines.join("\n").trim(),
    });
  }

  return {
    sourceFormat: "pptx",
    aspectRatio: slideW / Math.max(1, slideH),
    slides,
    objectUrls,
    cleanup: () => {
      objectUrls.forEach((u) => URL.revokeObjectURL(u));
    },
  };
}

/**
 * Wraps a parsed slide deck in a PDF.js-compatible document interface so the STEM Genius
 * AI Assistant, Text-to-Speech Audio Reader, Full-Document Search, and Progress Tracker
 * operate on PPTX/PPT decks identically to PDF files.
 */
export function createSlideDeckDocumentAdapter(deck: ParsedSlideDeck): PDFDocumentProxy {
  const adapter = {
    numPages: deck.slides.length,
    getPage: async (pageNumber: number) => {
      const slide = deck.slides[pageNumber - 1];
      const text = slide?.plainText || `Slide ${pageNumber}`;
      return {
        getTextContent: async () => ({
          items: [{ str: text }],
        }),
      };
    },
  };
  return adapter as unknown as PDFDocumentProxy;
}
