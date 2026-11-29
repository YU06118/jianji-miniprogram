
declare const requestAnimationFrame: ((callback: () => void) => number) | undefined;
declare const cancelAnimationFrame: ((id: number) => void) | undefined;

export const raf: (callback: () => void) => number =
  typeof requestAnimationFrame === 'function'
    ? (callback) => requestAnimationFrame(callback)
    : (callback) => setTimeout(callback, 16) as unknown as number;

export const cancelRaf: (id: number) => void =
  typeof cancelAnimationFrame === 'function'
    ? (id) => {
        cancelAnimationFrame(id);
      }
    : (id) => {
        clearTimeout(id as unknown as ReturnType<typeof setTimeout>);
      };
