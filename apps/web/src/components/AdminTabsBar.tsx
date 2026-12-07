import { XIcon } from '../icons';

export type AdminTab = {
  id: string;
  title: string;
  kind: 'system' | 'organization';
  workspaceId?: string;
};

type Props = {
  tabs: AdminTab[];
  activeId: string | null;
  onActivate: (tab: AdminTab) => void;
  onClose: (tab: AdminTab) => void;
};

export function AdminTabsBar({ tabs, activeId, onActivate, onClose }: Props) {
  if (tabs.length === 0) return null;

  return (
    <div className="tabs admin-tabs" role="tablist" aria-label="Администрирование">
      {tabs.map((tab) => (
        <div
          key={tab.id}
          className={`tab admin-tab${tab.id === activeId ? ' active' : ''}`}
          role="tab"
          aria-selected={tab.id === activeId}
          onClick={() => onActivate(tab)}
          title={tab.title}
        >
          <span className="tab-name">{tab.title}</span>
          <button
            className="tab-close"
            onClick={(event) => {
              event.stopPropagation();
              onClose(tab);
            }}
            aria-label={`Закрыть ${tab.title}`}
          >
            <XIcon width={12} height={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
