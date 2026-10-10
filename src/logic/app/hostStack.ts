/** A stack of hosts (e.g. toast hosts): the newest mounted is on top; unmounting removes it wherever it is. */
export function createHostStack<T>() {
  const hosts: { h: T }[] = [];
  return {
    add(h: T): () => void {
      const entry = { h };
      hosts.push(entry);
      return () => {
        const i = hosts.indexOf(entry);
        if (i >= 0) hosts.splice(i, 1);
      };
    },
    top: (): T | undefined => hosts[hosts.length - 1]?.h,
  };
}
