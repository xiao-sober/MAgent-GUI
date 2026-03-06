import type { ConversationWithSoM } from '@main/shared/types';

function messageSignature(message: ConversationWithSoM) {
  return [
    message.from,
    message.value,
    message.timing?.start ?? '',
    message.timing?.end ?? '',
    message.predictionParsed?.length ?? 0,
  ].join('|');
}

export function findMatchedMessageIndex(
  messages: ConversationWithSoM[],
  stepSeq: number | null | undefined,
) {
  if (!Number.isFinite(stepSeq) || !stepSeq || stepSeq <= 0) {
    return undefined;
  }

  let currentStepSeq = 0;
  for (let idx = 0; idx < messages.length; idx += 1) {
    const message = messages[idx];
    if (message?.from === 'gpt' && message.predictionParsed?.length) {
      currentStepSeq += 1;
      if (currentStepSeq === stepSeq) {
        return idx;
      }
    }
  }

  return undefined;
}

export function findBestImageMessageIndex(
  messages: ConversationWithSoM[],
  matchedMessageIndex: number | undefined,
) {
  if (matchedMessageIndex == null) return undefined;

  const matched = messages[matchedMessageIndex];
  if (matched?.screenshotBase64 || matched?.screenshotBase64WithElementMarker) {
    return matchedMessageIndex;
  }

  for (let idx = matchedMessageIndex; idx >= 0; idx -= 1) {
    const message = messages[idx];
    if (message?.screenshotBase64 || message?.screenshotBase64WithElementMarker) {
      return idx;
    }
  }

  return undefined;
}

export function findRunStartIndex(
  sessionMessages: ConversationWithSoM[],
  runMessages: ConversationWithSoM[],
) {
  if (!runMessages.length) return undefined;
  if (sessionMessages.length < runMessages.length) return undefined;

  const sessionKeys = sessionMessages.map(messageSignature);
  const runKeys = runMessages.map(messageSignature);

  outer: for (
    let startIdx = 0;
    startIdx <= sessionKeys.length - runKeys.length;
    startIdx += 1
  ) {
    for (let offset = 0; offset < runKeys.length; offset += 1) {
      if (sessionKeys[startIdx + offset] !== runKeys[offset]) {
        continue outer;
      }
    }
    return startIdx;
  }

  return undefined;
}
