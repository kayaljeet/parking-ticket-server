require('dotenv').config({ path: __dirname + '/.env' });
const { MongoClient } = require('mongodb');

const mongoUri = process.env.MONGO_URI;
if (!mongoUri) {
  console.error('Error: MONGO_URI is not defined in the environment.');
  process.exit(1);
}

const client = new MongoClient(mongoUri);

// Coordinates of real roads in Bangalore Urban and Hyderabad Hitech City
const roadLocations = [
  // --- Bangalore Urban Roads ---
  { name: 'MG Road, Bangalore', lat: 12.9738, lng: 77.6119 },
  { name: 'Brigade Road, Bangalore', lat: 12.9740, lng: 77.6075 },
  { name: 'Cunningham Road, Bangalore', lat: 12.9863, lng: 77.5975 },
  { name: '100 Feet Road, Indiranagar, Bangalore', lat: 12.9669, lng: 77.6413 },
  { name: '80 Feet Road, Koramangala, Bangalore', lat: 12.9352, lng: 77.6244 },
  { name: 'Outer Ring Road, Marathahalli, Bangalore', lat: 12.9562, lng: 77.7011 },
  { name: 'Bannerghatta Road, Bangalore', lat: 12.9038, lng: 77.6013 },
  { name: 'Hosur Road, Madiwala, Bangalore', lat: 12.9226, lng: 77.6218 },
  { name: 'Commercial Street, Bangalore', lat: 12.9822, lng: 77.6083 },
  { name: 'Outer Ring Road, Bellandur, Bangalore', lat: 12.9304, lng: 77.6784 },

  // --- Hyderabad Hitech City Roads ---
  { name: 'Hitech City Main Road, Hyderabad', lat: 17.4483, lng: 78.3741 },
  { name: 'Mindspace IT Park Road, Hyderabad', lat: 17.4425, lng: 78.3812 },
  { name: 'Inorbit Mall Road, Hyderabad', lat: 17.4348, lng: 78.3831 },
  { name: 'Madhapur Main Road, Hyderabad', lat: 17.4485, lng: 78.3905 },
  { name: 'Gachibowli - Miyapur Road, Hyderabad', lat: 17.4578, lng: 78.3644 },
  { name: 'Kondapur Main Road, Hyderabad', lat: 17.4622, lng: 78.3588 },
  { name: 'Kavuri Hills Road, Hyderabad', lat: 17.4402, lng: 78.3995 },
  { name: 'Jubilee Hills Road No. 36, Hyderabad', lat: 17.4355, lng: 78.4022 },
  { name: 'ISB Road, Gachibowli, Hyderabad', lat: 17.4178, lng: 78.3435 },
  { name: 'Cable Bridge Road, Durgam Cheruvu, Hyderabad', lat: 17.4205, lng: 78.3815 }
];

function generateIndianPhoneNumber() {
  const startDigits = ['6', '7', '8', '9'];
  const start = startDigits[Math.floor(Math.random() * startDigits.length)];
  let rest = '';
  for (let i = 0; i < 9; i++) {
    rest += Math.floor(Math.random() * 10);
  }
  return `+91${start}${rest}`;
}

function generateIndianVehiclePlate() {
  const states = ['KA', 'TG', 'AP'];
  const state = states[Math.floor(Math.random() * states.length)];
  
  // Random district/RTO code (e.g. 01 to 55)
  const rtoNum = Math.floor(Math.random() * 55) + 1;
  const rto = rtoNum < 10 ? `0${rtoNum}` : `${rtoNum}`;
  
  // Random alphabetical series
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const char1 = letters[Math.floor(Math.random() * 26)];
  const char2 = letters[Math.floor(Math.random() * 26)];
  const series = `${char1}${char2}`;
  
  // Random registration number
  const num = Math.floor(Math.random() * 9000) + 1000;
  
  return `${state}-${rto}-${series}-${num}`;
}

async function seedDatabase() {
  try {
    console.log('Connecting to MongoDB...');
    await client.connect();
    console.log('Connected.');

    const db = client.db('complaints_db');
    const collection = db.collection('complaints');

    console.log('Cleaning up existing complaints...');
    const deleteResult = await collection.deleteMany({});
    console.log(`Deleted ${deleteResult.deletedCount} existing complaints.`);

    const complaintsToInsert = [];

    // Distribute statuses and assignees so both roles have different types of data visible
    // Admin locations page displays: Pending or Active
    // Reportee locations page displays: Active AND assigned_to: 'Joe'
    // History displays: Completed
    roadLocations.forEach((location, index) => {
      let status;
      let assigned_to = '';
      let last_reviewed_by = '';

      if (index % 4 === 0) {
        status = 'Pending';
        assigned_to = ''; // Unassigned admin ticket
      } else if (index % 4 === 1) {
        status = 'Active';
        assigned_to = 'Joe'; // Active reportee ticket
      } else if (index % 4 === 2) {
        status = 'Completed';
        assigned_to = 'Joe';
        last_reviewed_by = 'Joe'; // Completed ticket
      } else {
        status = 'Closed';
        assigned_to = 'Joe';
        last_reviewed_by = 'DemoAdmin'; // Closed/Deleted ticket
      }

      const now = new Date();
      const createdTime = new Date(now.getTime() - Math.random() * 10 * 24 * 60 * 60 * 1000); // random time in last 10 days
      const modifiedTime = new Date(createdTime.getTime() + Math.random() * 5 * 60 * 60 * 1000); // 1-5 hours later

      const formatTimestamp = (d) => {
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        const hours = String(d.getHours()).padStart(2, '0');
        const minutes = String(d.getMinutes()).padStart(2, '0');
        const seconds = String(d.getSeconds()).padStart(2, '0');
        return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
      };

      complaintsToInsert.push({
        latitude: location.lat,
        longitude: location.lng,
        status: status,
        assigned_to: assigned_to,
        last_reviewed_by: last_reviewed_by,
        created_at: formatTimestamp(createdTime),
        last_modified: status === 'Pending' ? '' : formatTimestamp(modifiedTime),
        phone: generateIndianPhoneNumber(),
        registration_plate: generateIndianVehiclePlate(),
        location_name: location.name
      });
    });

    console.log(`Inserting ${complaintsToInsert.length} complaints...`);
    const insertResult = await collection.insertMany(complaintsToInsert);
    console.log(`Inserted ${insertResult.insertedCount} complaints successfully.`);

  } catch (error) {
    console.error('Error during seeding:', error);
  } finally {
    await client.close();
    console.log('MongoDB connection closed.');
  }
}

seedDatabase();
