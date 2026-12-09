/** Create a compact unified diff for a whole-file replacement. */
export function createUnifiedDiff(
  file: string,
  before: string,
  after: string
): string {
  if (before === after) return "";
  const oldLines = before.replace(/\r\n/g, "\n").split("\n");
  const newLines = after.replace(/\r\n/g, "\n").split("\n");
  if (oldLines.at(-1) === "") oldLines.pop();
  if (newLines.at(-1) === "") newLines.pop();
  const path = file.replaceAll("\\", "/");
  const lines = [
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -1,${oldLines.length} +1,${newLines.length} @@`,
    ...oldLines.map((line) => `-${line}`),
    ...newLines.map((line) => `+${line}`),
  ];
  return lines.join("\n") + "\n";
}
