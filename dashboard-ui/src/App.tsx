/** The product's name: never translated. */
const PRODUCT = 'MockServer';

/** The app shell. For now: the bar with the product name. */
export function App() {
  return (
    <header class="bar">
      <span class="product">{PRODUCT}</span>
    </header>
  );
}
