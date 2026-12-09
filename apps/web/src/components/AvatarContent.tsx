import { useEffect, useState } from 'react';
import { avatarUrl } from '../avatar';
import { initials } from '../utils';

export type AvatarSubject = {
  id?: string;
  userId?: string;
  name: string;
  avatarUpdatedAt?: string | null;
};

/**
 * Renders the uploaded avatar when there is one and falls back to name initials
 * (for users without a picture, and while the image is loading or broken).
 */
export function AvatarContent({ person }: { person: AvatarSubject }) {
  const [failed, setFailed] = useState(false);
  const source = avatarUrl(person);

  useEffect(() => {
    setFailed(false);
  }, [source]);

  if (source && !failed) {
    return (
      <img
        className="avatar-image"
        src={source}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
      />
    );
  }

  return <span aria-hidden="true">{initials(person.name)}</span>;
}
