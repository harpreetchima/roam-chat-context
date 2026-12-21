// A new hit per scenario so replay can change the source after queueing.
export function vaultNote(text = "") {
  const graphId = "12345678-1111-4000-8888-123456789abc";
  return {
    graphId,
    graph: "Studio",
    kind: "vault" as const,
    uid: "rv1_" + graphId + "_" + "a".repeat(43) + "_" + "b".repeat(43),
    path: "Plans/001.md",
    title: "Project outline",
    text,
  };
}
