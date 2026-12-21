import { BellIcon } from 'lucide-react';
import type { InternshipOption } from '../../types/types';
import InternshipSelector from './InternshipSelector';
import StatusPill from './StatusPill';
import { Link } from 'react-router-dom';

interface TopBarProps {
  options: readonly InternshipOption[];
  userInitials: string;
  status: string;
  onInternshipChange?: (option: InternshipOption) => void;
  onViewProfile?: () => void;
  onLogout?: () => void;
}

export default function TopBar({
  options,
  userInitials,
  status,
  onInternshipChange,
  onViewProfile,
  onLogout,
}: TopBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <InternshipSelector options={options} onChange={onInternshipChange} />
      <div className='hidden md:block'>
        <Link to='/notifications'>
          <BellIcon />
        </Link>
      </div>
      <StatusPill initials={userInitials} status={status} onViewProfile={onViewProfile} onLogout={onLogout} />
    </div>
  );
}
