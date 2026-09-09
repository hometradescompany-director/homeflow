/**
 * SQL function signature reader.
 *
 * CI runs in a different project than the database, so drift at the RPC
 * boundary shows up as a mysterious permission or argument error rather than a
 * failed test. This reads the committed migrations — the only source of truth
 * both projects share — and reduces every `public` function to the parts an
 * authenticated caller depends on: its argument list, its return type, and
 * whether it runs with the definer's privileges under a pinned search_path.
 *
 * Nothing here touches the network or the live database, so it is safe in CI.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export type RpcSignature = {
  /** `public.<name>` as written in the migration. */
  name: string;
  /** Argument list, normalised: `name type` pairs, defaults preserved. */
  args: string[];
  returns: string;
  /** RLS-relevant: a definer function runs with the owner's privileges. */
  securityDefiner: boolean;
  /** RLS-relevant: a definer function without a pinned search_path is unsafe. */
  searchPath: string | null;
  volatility: "volatile" | "stable" | "immutable" | null;
};

const FUNCTION_RE =
  /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(public\.[a-z0-9_]+)\s*\(([\s\S]*?)\)\s*RETURNS\s+([^\s]+(?:\s+[^\s]+)?)([\s\S]*?)(?:AS\s+\$\$|LANGUAGE\s+sql\s+AS\s+\$\$|\$function\$)/gi;

function splitArgs(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of trimmed) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts
    .map((part) => part.replace(/\s+/g, " ").trim().toLowerCase())
    .filter((part) => part.length > 0);
}

/** Parse every `public` function declaration out of one SQL text. */
export function parseRpcSignatures(sql: string): RpcSignature[] {
  const found: RpcSignature[] = [];
  for (const match of sql.matchAll(FUNCTION_RE)) {
    const [, name, args, returns, tail = ""] = match;
    const searchPath = /SET\s+search_path\s*=\s*([a-z0-9_,\s"']+)/i.exec(tail);
    const volatility = /\b(volatile|stable|immutable)\b/i.exec(tail);
    found.push({
      name: name!.toLowerCase(),
      args: splitArgs(args ?? ""),
      returns: returns!.replace(/\s+/g, " ").trim().toLowerCase(),
      securityDefiner: /SECURITY\s+DEFINER/i.test(tail),
      searchPath: searchPath ? searchPath[1]!.replace(/["']/g, "").replace(/\s+/g, "").trim() : null,
      volatility: volatility
        ? (volatility[1]!.toLowerCase() as RpcSignature["volatility"])
        : null,
    });
  }
  return found;
}

export const MIGRATIONS_DIR = "supabase/migrations";

/**
 * The current signature of every `public` function, latest declaration wins —
 * a later migration replacing a function is the one the database now holds.
 */
export function readRpcSignatures(root = process.cwd()): RpcSignature[] {
  const dir = path.join(root, MIGRATIONS_DIR);
  const files = readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .sort();
  const latest = new Map<string, RpcSignature>();
  for (const file of files) {
    for (const signature of parseRpcSignatures(readFileSync(path.join(dir, file), "utf8"))) {
      latest.set(signature.name, signature);
    }
  }
  return [...latest.values()].sort((a, b) => a.name.localeCompare(b.name));
}
