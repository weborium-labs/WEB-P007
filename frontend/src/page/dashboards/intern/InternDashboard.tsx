import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDocumentTitle } from '../../../hooks/useDocumentTitle';
import { logout } from '../../../services/auth.service';
// import { isOnboardingComplete } from '../../../lib/onboarding';
// import { useAuthStore } from '../../../store/auth.store';
// import OnboardingCard from '../../../component/onboarding/OnboardingCard';
import ChatsPanel from '../../../component/intern-dashboard/ChatsPanel';
import OverviewStats from '../../../component/intern-dashboard/OverviewStats';
import Salutation from '../../../component/intern-dashboard/Salutation';
import TasksSection from '../../../component/intern-dashboard/TaskSection';
import TopBar from '../../../component/intern-dashboard/Topbar';
import { CHATS, INTERN_NAME, INTERNSHIP_OPTIONS, OVERVIEW_STATS, TASKS } from '../../../data/intern-dashboard.data';
import { useAuthStore } from '../../../store/auth.store';


const InternDashBoard = () => {
  useDocumentTitle('Intern Dashboard');
  const navigate = useNavigate();
  const clearAuth = useAuthStore((s) => s.clearAuth);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  // const verificationStatus = useAuthStore((s) => s.user?.verificationStatus);
  // const showOnboarding = !isOnboardingComplete(verificationStatus);

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);

    try {
      await logout();
    } catch {
      // The local session is cleared below even when the request fails.
    } finally {
      clearAuth();
    }

    navigate('/auth/login', { replace: true });
  };

  const handleViewProfile = () => {
    navigate('/profile');
  };

  return (
    <main className="@container flex min-h-screen flex-col bg-grey-25 px-4 pb-8 pt-8 font-inter md:px-10">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 md:ml-[10px]">
        <Salutation name={INTERN_NAME} />
        <TopBar
          options={INTERNSHIP_OPTIONS}
          userInitials="IN"
          status="Active"
          onViewProfile={handleViewProfile}
          onLogout={handleLogout}
        />
      </header>

      <div className="mt-7 grid flex-1 grid-cols-1 gap-11 @min-[1200px]:grid-cols-[minmax(0,798px)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-[51px]">
          <OverviewStats stats={OVERVIEW_STATS} />
          <TasksSection tasks={TASKS} />
        </div>
        <ChatsPanel chats={CHATS} />
      </div>
    </main>
  );
};

export default InternDashBoard;
