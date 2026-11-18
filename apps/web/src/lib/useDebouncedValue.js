import { useEffect, useState } from 'react';

// Returns `value` only after it has stopped changing for `delay` ms.
// Each change clears the previous timer, so typing fires one request, not one per key.
export function useDebouncedValue(value, delay = 400) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
