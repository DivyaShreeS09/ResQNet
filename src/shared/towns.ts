/** Head towns of the 38 districts of Tamil Nadu, for choosing a place and for the state weather map. Positions are approximate town centres, not boundaries. */
export const TOWNS: readonly [name: string, lat: number, lng: number][] = [
  ['Chennai', 13.0827, 80.2707], ['Ariyalur', 11.1401, 79.0786], ['Chengalpattu', 12.6819, 79.9888], ['Coimbatore', 11.0168, 76.9558], ['Cuddalore', 11.748, 79.7714], ['Dharmapuri', 12.1277, 78.1579], ['Dindigul', 10.3673, 77.9803], ['Erode', 11.341, 77.7172],
  ['Kallakurichi', 11.7383, 78.9639], ['Kancheepuram', 12.8342, 79.7036], ['Karur', 10.9601, 78.0766], ['Krishnagiri', 12.5186, 78.2137], ['Madurai', 9.9252, 78.1198], ['Mayiladuthurai', 11.1035, 79.655], ['Nagapattinam', 10.7672, 79.8449], ['Nagercoil', 8.1833, 77.4119],
  ['Namakkal', 11.2189, 78.1674], ['Perambalur', 11.2342, 78.8807], ['Pudukkottai', 10.3833, 78.8001], ['Ramanathapuram', 9.3639, 78.8395], ['Ranipet', 12.9272, 79.333], ['Salem', 11.6643, 78.146], ['Sivaganga', 9.8433, 78.4809], ['Tenkasi', 8.9594, 77.3161],
  ['Thanjavur', 10.787, 79.1378], ['Theni', 10.0104, 77.4768], ['Thoothukudi', 8.7642, 78.1348], ['Tiruchirappalli', 10.7905, 78.7047], ['Tirunelveli', 8.7139, 77.7567], ['Tirupathur', 12.495, 78.5678], ['Tiruppur', 11.1085, 77.3411], ['Tiruvallur', 13.1231, 79.9119],
  ['Tiruvannamalai', 12.2253, 79.0747], ['Tiruvarur', 10.7661, 79.6344], ['Udhagamandalam', 11.4102, 76.695], ['Vellore', 12.9165, 79.1325], ['Viluppuram', 11.9401, 79.4861], ['Virudhunagar', 9.568, 77.9624],
];
/** Points on rivers for the modelled daily discharge. Each value is for a model square of about 5 km, not for a gauge. */
export const RIVERS: readonly [river: string, place: string, lat: number, lng: number][] = [
  ['Adyar', 'Chennai', 13.02, 80.18], ['Kosasthalaiyar', 'Tiruvallur', 13.18, 80.12], ['Palar', 'Chengalpattu', 12.6, 79.95], ['Cauvery', 'Tiruchirappalli', 10.84, 78.7], ['Vaigai', 'Madurai', 9.93, 78.12], ['Thamirabarani', 'Tirunelveli', 8.73, 77.71], ['Ponnaiyar', 'Cuddalore', 11.78, 79.72],
];
