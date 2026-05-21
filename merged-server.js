require('dotenv').config({ path: __dirname + '/.env' });
const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');
const cors = require('cors');

const app = express();
const port = process.env.PORT || 5000; // Use environment variable or default to 5000

app.use(cors()); // Enable CORS for all routes
app.use(express.json()); // Middleware to parse JSON bodies

// Load environment variables
const mongoUri = process.env.MONGO_URI;
const client = new MongoClient(mongoUri);

async function startServer() {
  try {
    // Connect to MongoDB
    await client.connect();
    console.log('Connected to MongoDB Atlas');

    const db = client.db('complaints_db');
    const collection = db.collection('complaints');

    // Helper to get paginated, searched, sorted results and map coordinates bounds
    async function getPaginatedAndFilteredResults(collection, baseQuery, req) {
      let queryFilter = { ...baseQuery };

      // 1. Search Query filter
      if (req.query.search) {
        const searchRegex = new RegExp(req.query.search, 'i');
        queryFilter.$or = [
          { registration_plate: searchRegex },
          { phone: searchRegex },
          { location_name: searchRegex },
          { assigned_to: searchRegex },
          { last_reviewed_by: searchRegex }
        ];
      }

      // 2. Map Bounding Box filter
      if (req.query.latMin && req.query.latMax && req.query.lngMin && req.query.lngMax) {
        const latMin = parseFloat(req.query.latMin);
        const latMax = parseFloat(req.query.latMax);
        const lngMin = parseFloat(req.query.lngMin);
        const lngMax = parseFloat(req.query.lngMax);
        queryFilter.latitude = { $gte: latMin, $lte: latMax };
        queryFilter.longitude = { $gte: lngMin, $lte: lngMax };
      }

      // 3. Sorting
      let sort = {};
      if (req.query.sortBy) {
        let sortField = req.query.sortBy;
        if (sortField === 'layout') {
          sortField = 'location_name';
        }
        const sortDirection = (req.query.sortOrder === 'descending' || req.query.sortOrder === 'desc') ? -1 : 1;
        sort[sortField] = sortDirection;
      } else {
        sort['created_at'] = -1; // Default newest first
      }

      // 4. Map View boundaries query (limit to 100, return bounds data format)
      if (req.query.latMin && req.query.latMax && req.query.lngMin && req.query.lngMax) {
        const total = await collection.countDocuments(queryFilter);
        const data = await collection.find(queryFilter).sort(sort).limit(100).toArray();
        const mapped = data.map(c => ({ ...c, layout: c.layout || c.location_name }));
        return { data: mapped, total };
      }

      // 5. Bypass pagination (all=true)
      if (req.query.all === 'true') {
        const data = await collection.find(queryFilter).sort(sort).toArray();
        const mapped = data.map(c => ({ ...c, layout: c.layout || c.location_name }));
        return mapped;
      }

      // 6. Standard pagination
      const page = parseInt(req.query.page, 10) || 1;
      const limit = parseInt(req.query.limit, 10) || 10;
      const skip = (page - 1) * limit;

      const total = await collection.countDocuments(queryFilter);
      const data = await collection.find(queryFilter).sort(sort).skip(skip).limit(limit).toArray();
      const mapped = data.map(c => ({ ...c, layout: c.layout || c.location_name }));

      return {
        data: mapped,
        total,
        page,
        totalPages: Math.ceil(total / limit)
      };
    }

    // --- Admin Routes ---
    const adminRouter = express.Router();

    // API to get all challans with status 'pending' or 'sent' for admin
    adminRouter.get('/locations', async (req, res) => {
      try {
        const baseQuery = { status: { $in: ['Pending', 'Active'] } };
        const result = await getPaginatedAndFilteredResults(collection, baseQuery, req);
        console.log(`Admin: Fetched Active/Pending challans`);
        res.json(result);
      } catch (error) {
        console.error('Admin: Error fetching challans:', error);
        res.status(500).send('Admin: Error fetching challans');
      }
    });

    // API to get all challans with status 'Completed' or 'Closed' for admin
    adminRouter.get('/completed', async (req, res) => {
      try {
        const baseQuery = { status: { $in: ['Completed', 'Closed'] } };
        const result = await getPaginatedAndFilteredResults(collection, baseQuery, req);
        console.log(`Admin: Fetched Completed/Closed challans`);
        res.json(result);
      } catch (error) {
        console.error('Admin: Error fetching completed challans:', error);
        res.status(500).send('Admin: Error fetching completed challans');
      }
    });

    // API to get a single challan by ID for admin
    adminRouter.get('/locations/:id', async (req, res) => {
      const { id } = req.params;
      if (!ObjectId.isValid(id)) {
        return res.status(400).send('Admin: Invalid ID format');
      }
      try {
        const objectId = new ObjectId(id);
        const challan = await collection.findOne({ _id: objectId });
        if (!challan) {
          return res.status(404).send('Admin: Challan not found');
        }
        res.json({ ...challan, layout: challan.layout || challan.location_name });
      } catch (err) {
        console.error('Admin: Error fetching challan:', err);
        res.status(500).send('Admin: Error fetching challan');
      }
    });

    // API to update challan details for admin
    adminRouter.put('/locations/:id', async (req, res) => {
      const { id } = req.params;
      const updatedData = req.body;

      console.log('Admin: Updating challan with ID:', id);
      console.log('Admin: Updated data:', updatedData);

      if (!ObjectId.isValid(id)) {
        return res.status(400).send('Admin: Invalid ID format');
      }

      try {
        const objectId = new ObjectId(id);
        const existingChallan = await collection.findOne({ _id: objectId });

        if (!existingChallan) {
          console.error('Admin: Challan not found:', id);
          return res.status(404).send('Admin: Challan not found');
        }

        const result = await collection.findOneAndUpdate(
          { _id: objectId },
          { $set: updatedData },
          { returnDocument: 'after' }
        );

        console.log('Admin: findOneAndUpdate result:', result);
        res.status(200).json(result);
      } catch (err) {
        console.error('Admin: Error updating challan:', err);
        res.status(500).send('Admin: Error updating challan');
      }
    });

    // --- Reportee Routes ---
    const reporteeRouter = express.Router();

    // API to get all challans with status 'pending' or 'sent' for reportee
    reporteeRouter.get('/locations', async (req, res) => {
      try {
        const baseQuery = {
          assigned_to: 'Joe', // Assuming 'Joe' is the reportee identifier
          status: 'Active'
        };
        const result = await getPaginatedAndFilteredResults(collection, baseQuery, req);
        console.log(`Reportee: Fetched Active challans for Joe`);
        res.json(result);
      } catch (error) {
        console.error('Reportee: Error fetching challans:', error);
        res.status(500).send('Reportee: Error fetching challans');
      }
    });

    // API to get all challans with status 'Completed' for reportee
    reporteeRouter.get('/completed', async (req, res) => {
      try {
        const baseQuery = {
          $and: [
            {
              $or: [
                { status: 'Completed' },
                { status: 'Closed' }
              ]
            },
            {
              $or: [
                { assigned_to: 'Joe' },
                { last_reviewed_by: 'Joe' }
              ]
            }
          ]
        };
        const result = await getPaginatedAndFilteredResults(collection, baseQuery, req);
        console.log(`Reportee: Fetched Completed/Closed challans for Joe`);
        res.json(result);
      } catch (error) {
        console.error('Reportee: Error fetching completed challans:', error);
        res.status(500).send('Reportee: Error fetching completed/challans');
      }
    });

    // API to get a single challan by ID for reportee
    reporteeRouter.get('/locations/:id', async (req, res) => {
      const { id } = req.params;
      if (!ObjectId.isValid(id)) {
        return res.status(400).send('Reportee: Invalid ID format');
      }
      try {
        const objectId = new ObjectId(id);
        const challan = await collection.findOne({ _id: objectId });
        if (!challan) {
          return res.status(404).send('Reportee: Challan not found');
        }
        res.json({ ...challan, layout: challan.layout || challan.location_name });
      } catch (err) {
        console.error('Reportee: Error fetching challan:', err);
        res.status(500).send('Reportee: Error fetching challan');
      }
    });

    // API to update challan details for reportee
    reporteeRouter.put('/locations/:id', async (req, res) => {
      const { id } = req.params;
      const updatedData = req.body;

      console.log('Reportee: Updating challan with ID:', id);
      console.log('Reportee: Updated data:', updatedData);

      if (!ObjectId.isValid(id)) {
        return res.status(400).send('Reportee: Invalid ID format');
      }

      try {
        const objectId = new ObjectId(id);
        const existingChallan = await collection.findOne({ _id: objectId });

        if (!existingChallan) {
          console.error('Reportee: Challan not found:', id);
          return res.status(404).send('Reportee: Challan not found');
        }

        const result = await collection.findOneAndUpdate(
          { _id: objectId },
          { $set: updatedData },
          { returnDocument: 'after' }
        );

        console.log('Reportee: findOneAndUpdate result:', result);
        res.status(200).json(result);
      } catch (err) {
        console.error('Reportee: Error updating challan:', err);
        res.status(500).send('Reportee: Error updating challan');
      }
    });

    // Mount routers
    app.use('/admin', adminRouter);
    app.use('/reportee', reporteeRouter);

    // Start the server
    app.listen(port, () => {
      console.log(`Merged server is running on http://localhost:${port}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

startServer();