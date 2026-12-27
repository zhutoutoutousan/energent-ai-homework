/** Generates a RFC-4122 v4 identifier for optimistic messages, submit ids, run ids. */
export function newId(prefix: string): string {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
          const rand = Math.floor(Math.random() * 16);
          const value = char === 'x' ? rand : (rand & 0x3) | 0x8;
          return value.toString(16);
        });
  return `${prefix}_${uuid}`;
}
