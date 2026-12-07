import { useCallback, useEffect, useState } from 'react';
import { readFavorites, writeFavorites } from '../favorites';

export function useFavorites(vaultId: string | null) {
  const [favorites, setFavorites] = useState<string[]>([]);

  useEffect(() => {
    setFavorites(vaultId ? readFavorites(vaultId) : []);
  }, [vaultId]);

  const toggleFavorite = useCallback(
    (path: string) => {
      if (!vaultId) return;
      setFavorites((previous) => {
        const next = previous.includes(path)
          ? previous.filter((item) => item !== path)
          : [...previous, path];
        writeFavorites(vaultId, next);
        return next;
      });
    },
    [vaultId],
  );

  return { favorites, toggleFavorite };
}
