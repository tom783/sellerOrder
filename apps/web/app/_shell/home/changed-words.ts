/** 전과 지금을 견주어 지금 쪽에서 달라진 낱말을 찾는다(design/blocks/task-detail.md "전과 지금"). 이어진 낱말은 하나로 묶는다. */
export function changedWords(before: string, now: string): { text: string; changed: boolean }[] {
  const split = (text: string) => text.split(/\s+/).filter(Boolean), old = split(before), words = split(now);
  let head = 0, tail = 0;
  if (old.length !== words.length) {
    const shorter = Math.min(old.length, words.length);
    while (head < shorter && old[head] === words[head]) head++;
    while (tail < shorter - head && old[old.length - 1 - tail] === words[words.length - 1 - tail]) tail++;
  }
  const changed = (word: string, index: number) => old.length === words.length ? word !== old[index] : index >= head && index < words.length - tail;
  return words.reduce<{ text: string; changed: boolean }[]>((runs, word, index) => {
    const last = runs.at(-1), value = changed(word, index);
    if (last?.changed === value) last.text += ` ${word}`; else runs.push({ text: word, changed: value });
    return runs;
  }, []);
}
