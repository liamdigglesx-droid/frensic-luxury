import InventoryBoard from '@/components/admin/InventoryBoard';

export default function AdminCars() {
  return (
    <InventoryBoard
      itemType="drive"
      title="Cars"
      subtitle="Fleet availability, rates and documents"
      noun="vehicle"
      loadLabel="Live availability needs the inventory service. Bookings are unaffected."
    />
  );
}
