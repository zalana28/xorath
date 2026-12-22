import "./style.css";
export const metadata = {
  title: "Forkline · XØRATH 3.1 Championship Edition",
  description:
    "Investigate a single hidden edit across four branches of a live process.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
