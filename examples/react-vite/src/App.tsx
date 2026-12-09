export function App() {
	const [n, setN] = useState<number>(0)
	return <button onClick={() => setN(n + 1)}>{n}</button>
}
