/** Every customer email is written here, so staff changes and future software updates read the same. */
const HEADLINE = { Approved: 'has been approved', Rejected: 'could not be accepted', 'Shipment Scheduled': 'has been scheduled for shipment', 'In Transit': 'is now in transit', Delivered: 'has been delivered' };

export const statusEmail = (send, booking, { status, location, note }, trackingId) => send({
  to: booking.email,
  subject: `Booking ${booking.ref}: ${status}`,
  text: [`Your booking ${booking.ref} ${HEADLINE[status] ?? 'has been updated'}.`, '', `Status: ${status}`, trackingId && `Tracking ID: ${trackingId}`, location && `Location: ${location}`, note && (status === 'Rejected' ? 'Reason: ' : '') + note].filter(Boolean).join('\n'),
});
