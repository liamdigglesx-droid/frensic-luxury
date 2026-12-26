import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import Navbar from './Navbar';
import Footer from './Footer';
import LocationGate from './LocationGate';
import AvailabilityConsole from './AvailabilityConsole';

export default function Layout() {
  const [availabilityOpen, setAvailabilityOpen] = useState(false);

  return (
    <div className="public-site frensic-page min-h-screen" style={{ backgroundColor: '#050505' }}>
      <Navbar onCheckAvailability={() => setAvailabilityOpen(true)} />
      <main>
        <LocationGate>
          <Outlet />
        </LocationGate>
      </main>
      <Footer />
      <AvailabilityConsole open={availabilityOpen} onOpenChange={setAvailabilityOpen} />
    </div>
  );
}
