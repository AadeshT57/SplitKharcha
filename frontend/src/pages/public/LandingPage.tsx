import { Link } from 'react-router-dom';

const FEATURES = [
  { title: 'Split any way', body: 'Equal shares, exact amounts or percentages — always accurate to the paisa.' },
  { title: 'Know who owes whom', body: 'Live balances for every member, with the fewest repayments needed to settle up.' },
  { title: 'Private by design', body: 'Only group members see a group. Every request is authorised on the server.' },
  { title: 'Record repayments', body: 'Mark repayments as they happen. SpendCircle keeps the ledger, your bank moves the money.' },
];

export function LandingPage() {
  return (
    <div>
      <section className="hero">
        <div>
          <p className="hero__eyebrow">Shared expenses, settled</p>
          <h1 className="hero__title">Split the bill, not the friendship.</h1>
          <p className="hero__lead">
            Create a group for a trip, a flat or a dinner. Add expenses as they happen and SpendCircle works out each person’s share and the
            simplest way to settle up.
          </p>
          <div className="hero__actions">
            <Link to="/register" className="btn btn--primary btn--large">
              Get started free
            </Link>
            <Link to="/login" className="btn btn--secondary btn--large">
              Log in
            </Link>
          </div>
        </div>
        <div className="example-card" aria-label="Example group summary">
          <p className="text-sm strong muted">Goa Trip · 4 members</p>
          <ul className="list">
            {[
              ['Dinner', 'Asha paid', '₹2,000.00'],
              ['Taxi', 'Rohan paid', '₹1,200.00'],
              ['Groceries', 'Meera paid', '₹800.00'],
            ].map(([what, who, amount]) => (
              <li key={what} className="list-item list-item--nowrap">
                <span>
                  <span className="strong">{what}</span> <span className="muted">· {who}</span>
                </span>
                <span className="strong num">{amount}</span>
              </li>
            ))}
          </ul>
          <div className="callout">
            <p className="callout__title">Simplest way to settle</p>
            <p>Kabir pays Asha ₹1,000.00</p>
            <p>Meera pays Rohan ₹200.00</p>
          </div>
        </div>
      </section>
      <section className="features">
        <div className="features__inner grid-4">
          {FEATURES.map((f) => (
            <div key={f.title}>
              <h2 className="section-title">{f.title}</h2>
              <p className="feature__text">{f.body}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
