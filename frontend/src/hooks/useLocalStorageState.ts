import { useEffect, useState } from 'react';

type Serializer<T> = (value: T) => string;
type Parser<T> = (value: string) => T;

const defaultSerializer = <T,>(value: T) => JSON.stringify(value);
const defaultParser = <T,>(value: string) => JSON.parse(value) as T;

export function useLocalStorageState<T>(
  key: string,
  initialValue: T,
  serializer: Serializer<T> = defaultSerializer,
  parser: Parser<T> = defaultParser,
) {
  const [state, setState] = useState<T>(() => {
    if (typeof window === 'undefined') {
      return initialValue;
    }
    try {
      const cached = window.localStorage.getItem(key);
      return cached ? parser(cached) : initialValue;
    } catch {
      return initialValue;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, serializer(state));
    } catch {
      // Ignore write errors in non-browser or restricted environments.
    }
  }, [key, serializer, state]);

  return [state, setState] as const;
}
