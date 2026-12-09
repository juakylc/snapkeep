/**
 * Formats the local date and time for Snapkeep's recording filename.
 *
 * @returns {string} A timestamp in `DDMMYYYY-HHMMSS` format.
 */
export default function getDateTime() {
    const date = new Date();
    const year = date.getFullYear().toString();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    return `${day}${month}${year}-${hours}${minutes}${seconds}`;
}