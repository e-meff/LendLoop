export function ErrorText({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <p role="alert" className="mt-2 text-sm text-red-700">
      {message}
    </p>
  );
}
