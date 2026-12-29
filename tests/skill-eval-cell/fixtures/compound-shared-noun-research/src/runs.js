export function queueRun(edition, panel) {
  // Copied, not referenced: the panel can be edited while the run is in progress.
  return { editionId: edition.id, memberIds: [...panel.memberIds], status: "queued" }
}

export function respondents(run) {
  return run.memberIds
}
