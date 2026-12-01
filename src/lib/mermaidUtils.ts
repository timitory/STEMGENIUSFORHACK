import mermaid from "mermaid";

export interface MermaidValidationResult {
  valid: boolean;
  error?: string;
  diagramType?: string;
}

/**
 * Extracts and cleans raw Mermaid code before parsing or rendering.
 * Strips accidental markdown backticks, trailing/leading whitespace,
 * and extracts the diagram from any stray explanatory prose.
 */
export function extractMermaidSource(raw: string): string {
  if (!raw || typeof raw !== "string") return "";
  let cleaned = raw.replace(/\r\n/g, "\n").trim();

  // Strip leading and trailing code fences (e.g. ```mermaid or ```)
  cleaned = cleaned.replace(/^`{3,}(?:mermaid)?\s*/i, "").replace(/`{3,}$/, "").trim();

  // Find where the actual diagram declaration starts
  const declMatch = cleaned.match(
    /\b(flowchart|graph|mindmap|sequenceDiagram|classDiagram|stateDiagram|erDiagram|timeline|gitGraph|pie|quadrantChart|sankey-beta|xychart-beta)\b/i
  );

  if (declMatch && declMatch.index !== undefined && declMatch.index > 0) {
    cleaned = cleaned.slice(declMatch.index).trim();
  } else if (!declMatch) {
    // If no declaration exists, prepend standard flowchart TD
    cleaned = "flowchart TD\n" + cleaned;
  }

  return cleaned;
}

/**
 * Intelligent deterministic grammar sanitizer for common LLM Mermaid syntax glitches.
 * Preserves all scientific terms, mechanisms, arrow directions, and labels verbatim.
 */
export function sanitizeMermaidSyntax(raw: string): string {
  const source = extractMermaidSource(raw);
  const lines = source.split("\n");
  const result: string[] = [];
  const declLine = lines[0].trim();
  result.push(declLine);

  const isFlowchart = /^(flowchart|graph)\b/i.test(declLine);

  for (let i = 1; i < lines.length; i++) {
    let line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      result.push("");
      continue;
    }
    if (trimmed.startsWith("%%")) {
      result.push(line);
      continue;
    }

    if (isFlowchart) {
      // 1. Wrap unquoted box bracket labels in double quotes: A[Hypothalamus (CRH)] -> A["Hypothalamus (CRH)"]
      line = line.replace(/([a-zA-Z0-9_-]+)\[([^\n"\]]+)\]/g, (_m, id, text) => {
        const escaped = text.replace(/"/g, "'").trim();
        return `${id}["${escaped}"]`;
      });

      // 2. Wrap unquoted decision diamond labels in double quotes: A{Is condition met?} -> A{"Is condition met?"}
      line = line.replace(/([a-zA-Z0-9_-]+)\{([^\n"\}]+)\}/g, (_m, id, text) => {
        const escaped = text.replace(/"/g, "'").trim();
        return `${id}{"${escaped}"}`;
      });

      // 3. Fix bare labels containing parentheses after arrows:
      // e.g. A --> Baroreceptors (e.g., Glossopharyngeal)
      line = line.replace(
        /(-->|---|==>|\.->)(?:\s*\|[^|]*\|)?\s*([a-zA-Z0-9_\s]+)\(([^)\n]+)\)/g,
        (_m, arrow, name, inside) => {
          const rawLabel = `${name.trim()} (${inside.trim()})`.replace(/"/g, "'");
          const safeId = name.trim().replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 24) || "Node";
          return `${arrow} ${safeId}["${rawLabel}"]`;
        }
      );

      // 4. Fix multi-word bare targets after arrows:
      // e.g. A --> Cortisol secretion; or A --> Cortisol secretion
      line = line.replace(
        /(-->|---|==>|\.->)(?:\s*\|[^|]*\|)?\s*([a-zA-Z0-9_]+(?:\s+[a-zA-Z0-9_]+)+)(;|\s*$)/g,
        (_m, arrow, words, term) => {
          const trimmedWords = words.trim();
          if (!/^[a-zA-Z0-9_]+$/.test(trimmedWords)) {
            const safeId = trimmedWords.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 24) || "Node";
            return `${arrow} ${safeId}["${trimmedWords}"]${term}`;
          }
          return _m;
        }
      );

      // 5. Fix multi-word bare source before arrow:
      // e.g. Negative Feedback --> B
      line = line.replace(
        /^(\s*)([a-zA-Z0-9_]+(?:\s+[a-zA-Z0-9_]+)+)\s*(-->|---|==>|\.->)/g,
        (_m, indent, words, arrow) => {
          const trimmedWords = words.trim();
          const safeId = trimmedWords.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 24) || "Node";
          return `${indent}${safeId}["${trimmedWords}"] ${arrow}`;
        }
      );

      // 6. Fix chained middle naked words between arrows:
      // e.g. B --> CORTISOL --> F["Target"]
      line = line.replace(
        /(-->|---|==>|\.->)\s*([a-zA-Z0-9_]+)\s*(-->|---|==>|\.->)/g,
        (_m, arrow1, word, arrow2) => {
          const safeId = word.trim();
          return `${arrow1} ${safeId}["${safeId}"] ${arrow2}`;
        }
      );

      // 7. Strip trailing semicolons after valid bracket nodes that can break parser
      line = line.replace(/(\["[^"\]]+"\])\s*;\s*$/g, "$1");
      line = line.replace(/(\{"[^"\}]+"\})\s*;\s*$/g, "$1");
    }

    result.push(line);
  }

  return result.join("\n");
}

/**
 * Validates Mermaid syntax using Mermaid v12 parser API.
 */
export async function validateMermaid(code: string): Promise<MermaidValidationResult> {
  try {
    mermaid.initialize({
      startOnLoad: false,
      suppressErrorRendering: true,
      securityLevel: "strict",
    });
    const parsed = await mermaid.parse(code.trim());
    return {
      valid: true,
      diagramType: (parsed as any)?.diagramType || "diagram",
    };
  } catch (err: any) {
    return {
      valid: false,
      error: err?.message || String(err),
    };
  }
}

/**
 * Converts any diagram code to a clean, structured, readable text-based fallback flow
 * so students never see a blank area or raw technical parser errors.
 */
export function generateTextFlowchartFallback(rawCode: string): string[] {
  return rawCode
    .split("\n")
    .map((l) => l.trim())
    .filter(
      (l) =>
        l &&
        !l.startsWith("%%") &&
        !/^(graph|flowchart|mindmap|sequenceDiagram|classDiagram|stateDiagram|erDiagram|timeline|subgraph|end)\b/i.test(l)
    )
    .map((l) =>
      l
        .replace(/([a-zA-Z0-9_-]+)\["?([^"\]]+)"?\]/g, "$2")
        .replace(/([a-zA-Z0-9_-]+)\{"?([^"\}]+)"?\}/g, "Decision: $2")
        .replace(/([a-zA-Z0-9_-]+)\("?([^"\)]+)"?\)/g, "$2")
        .replace(/-->\s*\|([^|]+)\|\s*/g, " --[$1]--> ")
        .replace(/-->/g, " → ")
        .replace(/---/g, " — ")
        .replace(/==>/g, " ⇒ ")
        .replace(/-\.->/g, " ⇢ ")
    );
}
