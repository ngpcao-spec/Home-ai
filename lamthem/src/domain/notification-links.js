const identifier = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const routePattern = new RegExp('^#/jobs/(invitation|recruitment|chat|review|push)/(' + identifier + ')$', 'i');
const idPattern = new RegExp('^' + identifier + '$', 'i');

export function notificationRoute(hash) {
  const match = typeof hash === 'string' && routePattern.exec(hash);
  return match ? { kind: match[1].toLowerCase(), id: match[2].toLowerCase(), hash } : null;
}

export function notificationLink({ invitation, job, conversation, review }) {
  if (review && idPattern.test(review)) return '#/jobs/review/' + review;
  if (conversation && idPattern.test(conversation)) return '#/jobs/chat/' + conversation;
  if (invitation && idPattern.test(invitation)) return '#/jobs/invitation/' + invitation;
  if (job && idPattern.test(job)) return '#/jobs/recruitment/' + job;
  return null;
}
