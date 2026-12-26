import { Badge } from '../ui/Badge';
import { GlassButton } from '../ui/GlassButton';
import {
  findCompVerification,
  isOpenLibraryUrl,
  type CompVerification,
  type SuggestedCompTitle,
} from '../../lib/open-library';

export function CompVerificationToggle({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="space-y-1">
      <label className="block text-sm">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={event => onChange(event.target.checked)}
        />{' '}
        Verify suggested comp titles via Open Library
      </label>
      <p className="text-xs text-slate-400">
        Only suggested comp title and author names are sent to Open Library — never any premise or manuscript text.
      </p>
    </div>
  );
}

export function CompTitleList({
  comps,
  verifications,
  verifying,
  notice,
  canVerify,
  onVerify,
}: {
  comps: SuggestedCompTitle[];
  verifications?: CompVerification[];
  verifying?: boolean;
  notice?: string;
  canVerify?: boolean;
  onVerify?: () => void;
}) {
  const checked = Boolean(verifications?.length);
  return (
    <div>
      <h4 className="text-sm font-semibold text-white mb-1">Comparable titles (AI-suggested)</h4>
      <p className="text-xs text-slate-400 mb-2">
        {checked
          ? 'Suggested by the model. Open Library was asked only for the suggested title and author names.'
          : 'Suggested by the model. External catalogue verification stays optional.'}
      </p>
      {notice && <p role="status" className="text-xs text-amber-100 mb-2">{notice}</p>}
      {verifying && <p role="status" className="text-xs text-slate-400 mb-2">Checking suggested comps on Open Library…</p>}
      <ul className="space-y-2 text-sm">
        {comps.map((item, index) => {
          const check = findCompVerification(verifications, item.title);
          return (
            <li key={`${index}-${item.title}`} className="space-y-1">
              <div>
                <span className="text-white">{item.title}</span>
                {item.author && <span className="text-slate-400"> by {item.author}</span>}
                <span className="text-slate-400"> — {item.whyItFits}</span>
              </div>
              {check?.status === 'verified' && (
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="success">Verified</Badge>
                  {check.firstPublishYear !== undefined && (
                    <span className="text-xs text-slate-400">{check.firstPublishYear}</span>
                  )}
                  {check.openLibraryUrl && isOpenLibraryUrl(check.openLibraryUrl) && (
                    <a
                      href={check.openLibraryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-emerald-300 underline"
                    >
                      Open Library
                    </a>
                  )}
                </div>
              )}
              {check?.status === 'unconfirmed' && (
                <Badge variant="outline">Unconfirmed</Badge>
              )}
            </li>
          );
        })}
      </ul>
      {canVerify && onVerify && (
        <div className="mt-3">
          <GlassButton type="button" variant="secondary" size="sm" disabled={verifying} onClick={onVerify}>
            {checked ? 'Verify comps again' : 'Verify comps'}
          </GlassButton>
        </div>
      )}
    </div>
  );
}
