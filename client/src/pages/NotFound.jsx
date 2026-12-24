import React from 'react';
import { Link } from 'react-router-dom';
import { Home } from 'lucide-react';

const NotFound = () => {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-6">
      <div className="max-w-md w-full text-left space-y-8">
        <p className="text-sm font-semibold text-slate-600">RouteGuardian / 404</p>
        <div className="space-y-3">
          <h1 className="text-4xl font-black text-white tracking-tight">
            Page not found
          </h1>
          <p className="text-slate-300 text-lg leading-relaxed">
            The page you are looking for doesn't exist, has been moved, or is restricted.
          </p>
        </div>

        {/* Only Go Home */}
        <div className="flex items-center justify-center pt-4">
          <Link
            to="/"
            className="w-full sm:w-auto flex items-center justify-center space-x-2 px-8 py-3.5 bg-primary-600 text-white font-bold rounded-2xl shadow-lg shadow-primary-200 hover:bg-primary-700 transition-all"
          >
            <Home size={20} />
            <span>Go Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
};

export default NotFound;
