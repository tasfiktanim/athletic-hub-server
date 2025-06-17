const express = require('express');
const cors = require('cors');
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const { auth } = require('firebase-admin');
const jwt = require('jsonwebtoken');
require('dotenv').config();
const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.mmruxh1.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

const admin = require("firebase-admin");
const decoded  = Buffer.from(process.env.FB_SERVICE_KEY,'base64').toString('utf8')
const serviceAccount = JSON.parse(decoded);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

// Middleware to verify Firebase ID Token
const Token = async (req, res, next) => {
  const authHeader = req.headers?.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).send({ message: 'Unauthorized access: No or malformed token' });
  }


  const token = authHeader.split(' ')[1];
  try {
    const decodedToken = await admin.auth().verifyIdToken(token);

    req.user = decodedToken;

    req.decoded = decodedToken;

    next();
  } catch (err) {
    console.error('Token verification failed:', err.message);
    return res.status(401).send({ message: 'Unauthorized access: Invalid token' });
  }
};


app.post('/auth/login', async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ 
        success: false,
        message: 'Email is required' 
      });
    }

    // Verify the user exists in Firebase
    const firebaseUser = await admin.auth().getUserByEmail(email);
    
    // Create JWT token
    const token = jwt.sign(
      { 
        email: firebaseUser.email, 
        uid: firebaseUser.uid,
        name: firebaseUser.displayName || ''
      },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '1d' }
    );

    res.json({ 
      success: true,
      token,
      user: {
        email: firebaseUser.email,
        name: firebaseUser.displayName || '',
        uid: firebaseUser.uid
      }
    });

  } catch (error) {
    console.error('Login error:', error);
    
    if (error.code === 'auth/user-not-found') {
      return res.status(404).json({ 
        success: false,
        message: 'User not found' 
      });
    }
    
    res.status(500).json({ 
      success: false,
      message: 'Internal server error' 
    });
  }
});

async function run() {
  try {
    
    // await client.connect();

    const hubsCollection = client.db('athletic_hub').collection('hubs');

    const bookingCollection = client.db('athletic_hub').collection('booking');

    const eventsCollection = client.db('athletic_hub').collection('events');


    // booking related apis

    app.post('/booking', async (req, res) => {
      try {
        const booking = req.body;
        const result = await bookingCollection.insertOne(booking);
        res.send(result);
      } catch (err) {
        res.status(500).send({ error: 'Booking failed', message: err.message });
      }
    });


    app.get('/bookings',Token, async (req, res) => {
      try {
        const email = req.query.email;
        if (!email) return res.status(400).send({ error: 'Email is required' });

        if(email !== req.decoded.email){
          return res.status(403).message({message: 'forbidden access'})
        }


        const query = { userEmail: email };
        const bookings = await bookingCollection.find(query).toArray();
        res.send(bookings);
      } catch (err) {
        res.status(500).send({ error: 'Failed to fetch bookings', message: err.message });
      }
    });

    app.delete('/bookings/:id', async (req, res) => {
      try {
        const id = req.params.id;
        const result = await bookingCollection.deleteOne({ _id: new ObjectId(id) });

        if (result.deletedCount === 0) {
          return res.status(404).send({ error: 'Booking not found' });
        }

        res.send({ message: 'Booking cancelled successfully' });
      } catch (err) {
        res.status(500).send({ error: 'Failed to delete booking', message: err.message });
      }
    });

    // Event related APIs

    app.get('/events', async (req, res) => {
      try {
        const events = await eventsCollection.find().toArray();
        res.json({
          success: true,
          data: events
        });
      } catch (err) {
        console.error('Error fetching all events:', err);
        res.status(500).json({
          success: false,
          message: 'Failed to fetch events',
          error: err.message
        });
      }
    });

    app.get('/events/:id', async (req, res) => {
  try {
    const id = req.params.id;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid event ID format'
      });
    }

    const event = await eventsCollection.findOne({ _id: new ObjectId(id) });
    
    if (!event) {
      return res.status(404).json({
        success: false,
        message: 'Event not found'
      });
    }
    
    res.json({
      success: true,
      data: event
    });
  } catch (err) {
    console.error('Error fetching event:', err);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch event',
      error: err.message
    });
  }
});

    app.post('/events', async (req, res) => {
      try {
        const event = req.body;

        
        if (!event.eventName || !event.creatorEmail) {
          return res.status(400).json({
            success: false,
            message: 'Event name and creator email are required'
          });
        }

        event.createdAt = new Date();
        const result = await eventsCollection.insertOne(event);

        res.status(201).json({
          success: true,
          insertedId: result.insertedId,
          message: 'Event created successfully'
        });

      } catch (err) {
        console.error('Error creating event:', err);
        res.status(500).json({
          success: false,
          message: 'Failed to create event',
          error: err.message
        });
      }
    });

    app.get('/events/user/:email',Token, async (req, res) => {
      try {
        const email = req.params.email;
        const events = await eventsCollection.find({ creatorEmail: email }).toArray();
        res.json({
          success: true,
          data: events
        });
      } catch (err) {
        console.error('Error fetching events:', err);
        res.status(500).json({
          success: false,
          message: 'Failed to fetch events',
          error: err.message
        });
      }
    });

    app.delete('/events/:id', async (req, res) => {
      try {
        const id = req.params.id;
        const result = await eventsCollection.deleteOne({ _id: new ObjectId(id) });

        if (result.deletedCount === 0) {
          return res.status(404).json({
            success: false,
            message: 'Event not found'
          });
        }

        res.json({
          success: true,
          message: 'Event deleted successfully'
        });
      } catch (err) {
        console.error('Delete error:', err);
        res.status(500).json({
          success: false,
          message: 'Failed to delete event',
          error: err.message
        });
      }
    });


    app.put('/events/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const updateData = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid event ID format'
      });
    }


    if (!updateData.eventName || !updateData.eventType || !updateData.eventDate) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields'
      });
    }


    delete updateData._id;
    delete updateData.creatorEmail;
    delete updateData.createdAt;

  
    updateData.updatedAt = new Date();

    const result = await eventsCollection.updateOne(
      { _id: new ObjectId(id) },
      { $set: updateData }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'Event not found'
      });
    }

    // Return the updated data
    const updatedEvent = await eventsCollection.findOne({ _id: new ObjectId(id) });
    
    res.json({
      success: true,
      message: 'Event updated successfully',
      data: updatedEvent
    });
  } catch (err) {
    console.error('Update error:', err);
    res.status(500).json({
      success: false,
      message: 'Failed to update event',
      error: err.message
    });
  }
});


    // hubs_api


    app.get('/hubs', async (req, res) => {
      const cursor = hubsCollection.find();
      const result = await cursor.toArray();
      res.send(result);
    })

    app.get('/hubs/:id',async (req, res) => {
      const id = req.params.id;
      const query = { _id: id };
      const result = await hubsCollection.findOne(query);
      res.send(result);
    });


    app.post('/hubs', async (req, res) => {
      const newEvent = req.body;
      console.log(newEvent);
      const result = await hubsCollection.insertOne(newEvent);
      res.send(result);
    })

// Get all hubs (which are essentially events)

app.get('/all-hubs', async (req, res) => {
  const cursor = hubsCollection.find();
  const result = await cursor.toArray();
  res.send(result);
});


// Get single hub (event) by ID
app.get('/hubs/:id', async (req, res) => {
  try {
    const id = req.params.id;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).send({ error: 'Invalid ID format' });
    }

    const event = await eventsCollection.findOne({ _id: new ObjectId(id) });
    
    if (!event) {
      return res.status(404).send({ error: 'Hub not found' });
    }
    
    res.send(event);
  } catch (err) {
    res.status(500).send({ error: 'Failed to fetch hub', message: err.message });
  }
});


// Get all events


app.get('/events', async (req, res) => {
  try {
    const events = await eventsCollection.find().toArray();
    res.json({
      success: true,
      data: events
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Failed to fetch events'
    });
  }
});


    // Send a ping to confirm a successful connection
    // await client.db("admin").command({ ping: 1 });
    // console.log("Pinged your deployment. You successfully connected to MongoDB!");
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);


app.get('/', (req, res) => {
  res.send('Server is running')
});

app.listen(port, () => {
  console.log(`Server is running on port ${port}`)
})