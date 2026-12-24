// Only collapse repeated transport prompts in the transcript. The original history
// still goes to the assistant, including intentional repeats of other messages.
export function displayTurns(messages) {
  return messages.filter((message,i) => {
    const mode = messages[i - (message.role === 'user' ? 0 : 1)];
    const reply = messages[i + (message.role === 'user' ? 1 : 0)];
    const start = i - (message.role === 'user' ? 0 : 1);
    return !(start >= 2 && mode?.role === 'user' &&
      /^(Sea \(maritime\)|Air freight|Road)$/i.test(mode.text) &&
      reply?.role === 'ai' && reply.text &&
      messages[start-2].text === mode.text && messages[start-1].text === reply.text);
  });
}

export function completionText(text) {
  if (!text) return 'Open Shipments to check the saved route.';
  if (!/shipment ID: [a-f0-9]{24}\.$/i.test(text)) return text;
  return text.split('. Vector metrics,')[0].replace('Successfully calculated and saved the ', 'Saved the ') + '.';
}
