export function getStageActivity(stage) {
  return [
    ...stage.comments
      .filter((comment) => !comment.status_history_id)
      .map((item) => ({ type: 'comment', item })),
    ...stage.history.map((item) => ({
      type: 'history',
      item,
      attachment: stage.comments.find(
        (comment) =>
          String(comment.status_history_id) === String(item.id),
      ),
    })),
  ].sort(
    (first, second) =>
      new Date(second.item.created_at).getTime() -
      new Date(first.item.created_at).getTime(),
  )
}
