import type { Member } from '../lib/types';

interface MemberChipPickerProps {
  members: Member[];
  selectedId: string | null;
  onSelect: (memberId: string | null) => void;
  includeAll?: boolean;
  allLabel?: string;
  size?: 'sm' | 'md';
}

export function MemberChipPicker({
  members,
  selectedId,
  onSelect,
  includeAll = false,
  allLabel = 'All family',
  size = 'md',
}: MemberChipPickerProps) {
  const pad = size === 'sm' ? 'px-3 py-1.5 text-xs min-h-9' : 'px-3.5 py-2 text-sm min-h-11';

  return (
    <div className="flex flex-wrap gap-2">
      {includeAll && (
        <button
          type="button"
          onClick={() => onSelect(null)}
          className={`${pad} rounded-full font-medium border transition-colors cursor-pointer ${
            selectedId === null
              ? 'bg-teal-700 text-white border-teal-700'
              : 'bg-white text-slate-700 border-slate-200 hover:border-teal-300'
          }`}
        >
          {allLabel}
        </button>
      )}
      {members.map((member) => {
        const active = selectedId === member.id;
        return (
          <button
            key={member.id}
            type="button"
            onClick={() => onSelect(member.id)}
            className={`${pad} rounded-full font-medium border transition-colors cursor-pointer ${
              active
                ? 'bg-teal-700 text-white border-teal-700'
                : 'bg-white text-slate-700 border-slate-200 hover:border-teal-300'
            }`}
          >
            {member.full_name}
          </button>
        );
      })}
    </div>
  );
}
