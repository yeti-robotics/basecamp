import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { displayName } from '@/lib/member-name';
import type { RosterMember } from '@/lib/roster';

export function MemberAvatar({
  member,
  className,
}: {
  member: Pick<RosterMember, 'name' | 'preferredName'> & { image?: string | null };
  className?: string;
}) {
  const initials = displayName(member)
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  return (
    <Avatar aria-hidden="true" className={className}>
      {member.image && <AvatarImage src={member.image} alt="" />}
      <AvatarFallback className="text-xs font-medium text-foreground/80">{initials}</AvatarFallback>
    </Avatar>
  );
}
