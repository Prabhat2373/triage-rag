export function asksForProcedure(query: string) {
  return /\b(?:how (?:to|do (?:i|we)|can (?:i|we))|step[ -]by[ -]step|end[ -]to[ -]end|(?:complete|full) (?:guide|walkthrough)|walk me through)\b/i.test(query);
}

export function isReactionToAnswer(query: string) {
  return /^(?:are you (?:kidding me|serious|sure)|you(?:'re| are) kidding(?: me)?|really|seriously|no way|that (?:sounds|seems) (?:wrong|odd)|that (?:doesn't|does not) sound right)[?!.,\s]*$/i.test(query.trim());
}

export function isConversationalFollowUp(query: string) {
  if (isReactionToAnswer(query)) return true;
  const normalized = query.toLowerCase().trim().replace(/^(?:ok(?:ay)?|sure|right|got it)[,.!\s]+/, '');
  if (normalized.length > 260) return false;
  if (/^(?:is (?:there|that) only one step|(?:what|which) (?:is the |are the )?(?:next|remaining) steps?|(?:give|show) me (?:the )?(?:complete|full|remaining) (?:steps|guide|walkthrough))\b/.test(normalized)) return true;
  // Accept informal questions such as “is it requires zone?” as well as “does it require a zone?”
  const questionAboutPriorSubject = /^(?:is|does|did|will|would|can|could|should|must|has) (?:it\b|(?:this|that)(?=[?!.,]*$|\s+(?:also |still )?(?:need|require|work|support|use|have|be)\w*\b))/;
  const questionAboutPrerequisites = /^(?:do|does|did|will|would|can|could|should|must) (?:i|we|you) (?:also |still )?(?:need|have to|require)\b/;
  if (questionAboutPriorSubject.test(normalized) || questionAboutPrerequisites.test(normalized)) return true;

  const hasBackwardReference = /\b(?:for|about|with|without|on|enable|disable|configure|set up|do|use|find) (?:this|that|it)(?=$|[?!.,]|\s+(?:in|on|under|from|by|globally|again)\b)/.test(normalized);
  if (hasBackwardReference && /^(?:is|are|can|could|should|do|does|how|what|where|which|why|any|and|what about)\b/.test(normalized)) return true;

  return /^(?:anything else|what else|any other (?:checks|steps|ideas|suggestions)|what (?:should|can) (?:i|we) (?:check|try|do) next|how (?:can|do|should) (?:i|we) (?:verify|confirm|test) (?:it|that|this)|(?:can you |could you )?(?:explain|elaborate|expand on) (?:it|that|this)|(?:what|why|how) (?:did|does|would|should|could) (?:it|that|this)\b)/.test(normalized);
}

export function isGreetingOrAcknowledgment(query: string) {
  return /^(?:hi|hello|hey|thanks|thank you|got it|ok(?:ay)?)[!.\s]*$/i.test(query);
}

export function replyOpeningGuidance(isFirstTurn: boolean) {
  return isFirstTurn
    ? 'This is the first reply. A brief, natural greeting is welcome when it fits the user’s message. Vary the wording and avoid a stock opener.'
    : 'This conversation is already underway. Start directly with the answer or a fitting acknowledgment, without a greeting or welcome.';
}
