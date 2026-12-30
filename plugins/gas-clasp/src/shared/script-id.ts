/** scriptId か、script の URL から scriptId を取り出す。形が違えば null。 */
export function parseScriptId(input: string): string | null {
  const value = input.trim();
  const id =
    value.match(
      /^https:\/\/script\.google\.com\/(?:a\/(?:macros\/)?[^/]+\/)?(?:u\/\d+\/)?(?:home\/projects|macros\/library\/d|d)\/([^/?#]+)/,
    )?.[1] ?? value;
  // AKfyc で始まる値は、Web アプリの配備の id である。
  return /^[A-Za-z0-9_-]{50,70}$/.test(id) && !id.startsWith("AKfyc") ? id : null;
}
