import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import BookingEngine from './BookingEngine';
import useChosenLocation from '@/hooks/useChosenLocation';

/**
 * The single availability console shared by every public view. It is opened
 * from the navbar, so the date search does not have to be duplicated into
 * Rooms, Cars, About, Contact, or the city heroes.
 */
export default function AvailabilityConsole({ open = false, onOpenChange = (..._args) => {} } = {}) {
  const site = useChosenLocation();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="z-[70] max-h-[92svh] w-[calc(100%-2rem)] max-w-5xl overflow-y-auto border border-white/10 bg-[#050505] p-5 text-[#F9F9F9] sm:p-8"
        overlayClassName="z-[70] bg-black/85"
        aria-describedby="availability-console-description"
        style={{
          // Center with inset and auto margins, not a transform. The shared
          // dialog's enter animation also writes `transform`, which can leave
          // the taller Abuja console visibly shifted away from the viewport's
          // center while that animation is running.
          inset: 0,
          margin: 'auto',
          height: 'fit-content',
          transform: 'none',
          animation: 'none',
        }}
      >
        <DialogHeader className="pr-8 text-left">
          <p className="eyebrow mb-2" style={{ color: '#C9A84C' }}>
            {site ? `Availability · ${site.name}` : 'Availability · location required'}
          </p>
          <DialogTitle className="font-serif text-3xl font-light" style={{ color: '#F9F9F9' }}>
            Check Availability
          </DialogTitle>
          <DialogDescription id="availability-console-description" className="text-sm leading-relaxed" style={{ color: '#aaaaaa' }}>
            {site
              ? `Choose your dates for Frensic ${site.name}. Your location is kept for this session.`
              : 'Pick a location first to see rooms or cars, check availability, or book.'}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-2 flex justify-center">
          <BookingEngine
            location={site}
            onLocationChosen={() => onOpenChange(false)}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
