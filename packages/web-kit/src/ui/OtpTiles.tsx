export function OtpTiles({ code }: { code: string }) {
  const digits = code.split('');
  return (
    <div className="otp-tiles" aria-label={`Code ${digits.join(' ')}`} role="img">
      {digits.map((d, i) => (
        <span key={i} aria-hidden="true">{d}</span>
      ))}
    </div>
  );
}
