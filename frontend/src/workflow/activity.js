export function getStageActivity(stage) {
  return [
    ...stage.comments.map((item) => ({ type: 'comment', item })),
    ...stage.history.map((item) => ({ type: 'history', item })),
  ].sort(
    (first, second) =>
      new Date(second.item.created_at).getTime() -
      new Date(first.item.created_at).getTime(),
  )
}
