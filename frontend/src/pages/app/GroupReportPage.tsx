import { ArrowLeft, Printer } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { usePageTitle } from '../../components/DocumentTitle';
import { Button, ErrorState, Money, Spinner } from '../../components/ui';
import { CurrencyContext } from '../../lib/currency';
import { formatDate, formatDateTime, titleCase } from '../../lib/format';
import { useApi } from '../../lib/useApi';

type Report = {
  group: { id: string; name: string; description: string | null; currency: string; createdAt: string; archived: boolean };
  generatedAt: string;
  totals: { expensesPaise: number; expenseCount: number; settlementsPaise: number; settlementCount: number };
  balances: Array<{ userId: string; name: string; netPaise: number }>;
  suggestedTransfers: Array<{ fromUserId: string; toUserId: string; fromName: string; toName: string; amountPaise: number }>;
  expenses: Array<{ id: string; expenseDate: string; description: string; category: string | null; amountPaise: number; splitType: string; paidByName: string }>;
  settlements: Array<{ id: string; settledOn: string; amountPaise: number; fromName: string; toName: string }>;
};

/** Print-friendly summary; "Save as PDF" in the browser's print dialog produces the PDF export. */
export function GroupReportPage() {
  const { groupId = '' } = useParams();
  const { data, error, loading, reload } = useApi<Report>(`/groups/${groupId}/report`);
  usePageTitle(data?.group.name ? `Report · ${data.group.name}` : null);

  if (loading && !data) return <Spinner label="Preparing report…" />;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return null;

  return (
    <CurrencyContext.Provider value={data.group.currency}>
      <div className="no-print row-between section-head">
        <Link to={`/app/groups/${groupId}`} className="back-link">
          <ArrowLeft size={16} aria-hidden="true" />
          Back to group
        </Link>
        <Button onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" />
          Print / Save as PDF
        </Button>
      </div>
      <article className="report">
        <header className="report__header">
          <p className="report__brand">SplitKharcha</p>
          <h1 className="page-title">{data.group.name}</h1>
          {data.group.description && <p className="page-description">{data.group.description}</p>}
          <p className="caption">
            {data.group.currency} · generated {formatDateTime(data.generatedAt)}
            {data.group.archived && ' · archived'}
          </p>
        </header>

        <section className="report__section">
          <h2 className="section-title">Summary</h2>
          <dl className="report__totals">
            <div>
              <dt>Total spent</dt>
              <dd>
                <Money paise={data.totals.expensesPaise} /> <span className="muted">({data.totals.expenseCount} expenses)</span>
              </dd>
            </div>
            <div>
              <dt>Repaid</dt>
              <dd>
                <Money paise={data.totals.settlementsPaise} /> <span className="muted">({data.totals.settlementCount} repayments)</span>
              </dd>
            </div>
          </dl>
        </section>

        <section className="report__section">
          <h2 className="section-title">Balances</h2>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col" className="num-cell">
                  Net balance
                </th>
              </tr>
            </thead>
            <tbody>
              {data.balances.map((b) => (
                <tr key={b.userId}>
                  <td>{b.name}</td>
                  <td className="num-cell">
                    <Money paise={b.netPaise} signed />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.suggestedTransfers.length > 0 ? (
            <>
              <h3 className="report__subtitle">To settle up</h3>
              <ul className="report__list">
                {data.suggestedTransfers.map((t) => (
                  <li key={`${t.fromUserId}-${t.toUserId}`}>
                    {t.fromName} pays {t.toName} <Money paise={t.amountPaise} />
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm">Everyone is settled up.</p>
          )}
        </section>

        <section className="report__section">
          <h2 className="section-title">Expenses</h2>
          {data.expenses.length === 0 ? (
            <p className="text-sm muted">No expenses.</p>
          ) : (
            <table className="table table--stack">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Description</th>
                  <th scope="col">Paid by</th>
                  <th scope="col" className="report__optional">
                    Category
                  </th>
                  <th scope="col" className="num-cell">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.expenses.map((e) => (
                  <tr key={e.id}>
                    <td data-label="Date">{formatDate(e.expenseDate)}</td>
                    <td data-label="Description">{e.description}</td>
                    <td data-label="Paid by">{e.paidByName}</td>
                    <td data-label="Category" className="report__optional">
                      {e.category ? titleCase(e.category) : '—'}
                    </td>
                    <td data-label="Amount" className="num-cell">
                      <Money paise={e.amountPaise} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {data.settlements.length > 0 && (
          <section className="report__section">
            <h2 className="section-title">Repayments</h2>
            <table className="table table--stack">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">From</th>
                  <th scope="col">To</th>
                  <th scope="col" className="num-cell">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.settlements.map((s) => (
                  <tr key={s.id}>
                    <td data-label="Date">{formatDate(s.settledOn)}</td>
                    <td data-label="From">{s.fromName}</td>
                    <td data-label="To">{s.toName}</td>
                    <td data-label="Amount" className="num-cell">
                      <Money paise={s.amountPaise} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </article>
    </CurrencyContext.Provider>
  );
}
