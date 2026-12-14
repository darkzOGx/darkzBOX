"use client";
import { TriangleAlert } from "lucide-react";
export default function PageError({ reset }: { reset: () => void }) {
  return (
    <div className="page">
      <div role="alert" className="panel text-center px-6 py-14">
        <TriangleAlert className="text-amber-300 mx-auto mb-4" />
        <h1 className="text-xl font-semibold mb-2">This page couldn’t load</h1>
        <p className="muted mb-5">Try again or check the workspace database connection.</p>
        <button className="btn" onClick={reset}>
          Retry
        </button>
      </div>
    </div>
  );
}
