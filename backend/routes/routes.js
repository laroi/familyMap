const { create } = require('domain');
const express = require('express');
const multer = require('multer');
const path = require('path');
const router = express.Router();
const storage = multer.memoryStorage();
const upload = multer({ storage: storage });
const personImagePath = '/images/person/'
const houseImagePath = '/images/house/'
const { createThumbnail, saveFileToDisk, deleteFileIfExists } = require('../utils/util')
const { driver } = require('../db');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { session } = require('neo4j-driver');

JWT_SECRET='TEST_secret'
JWT_EXPIRES_IN=3600

const authenticateToken = (req, res, next) => {
  console.log(req.header('Authorization'))
  const token = req.header('Authorization').split(" ")[1];
  if (!token) return res.status(401).json({ message: 'Access Denied' });

  try {
    const verified = jwt.verify(token, JWT_SECRET);
    req.user = verified;
    next();
  } catch (err) {
    console.log(err)
    res.status(400).json({ message: 'Invalid Token' });
  }
};

// REST API route for a simple message
const getFileName = (file, relPath) => {
  const fileExtension = path.extname(file.originalname);
  const uniqueFilename = `${Date.now()}-${Math.round(Math.random() * 1E9)}${fileExtension}`;
  return {
    img: path.join(__dirname, '..', 'public', relPath, uniqueFilename),
    imgRelPath: path.join( relPath, uniqueFilename),
    thumb: path.join(__dirname, '..', 'public', relPath+'thumb/', uniqueFilename),
    thumbRelPath: path.join( relPath+'thumb/', uniqueFilename),
  };
}

const doesHouseExists  = async(id, session) => {
  const house = await session.run('MATCH (h: House { id: $id }) RETURN h', {id: id})
  return house.records.length === 0 ? false : true
}

const buildUpdateQuery = (id, updateData) => {
  if (!id || !updateData || Object.keys(updateData).length === 0) {
    throw new Error('Invalid input data');
  }

  // Prepare the SET clause
  const setClause = Object.keys(updateData)
    .map(field => `u.${field} = $${field}`)
    .join(', ');

  // Construct the full query
  const query = `
    MATCH (u: Person {id: $id})
    SET ${setClause}
    RETURN u
  `;

  return query;
};

const getRelations = async (relationType, newUserGender, existingUserGender, existingUserId, session, newUserId, existingParentId) => {
  switch(relationType) {
    case 'child' : {
      const queries = []
      queries.push(session.run(
        'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:CHILD_OF]-(newUser)',
        { existingUserId, newUserId }
      ))
      if (newUserGender === 'male') {        
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:SON_OF]-(newUser)',
          { existingUserId, newUserId }
        ))
      } else if (newUserGender === 'female') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:DAUGHTER_OF }]-(newUser)',
          { existingUserId, newUserId }
        ))
      }

      queries.push(session.run(
        'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:PARENT_OF]->(newUser)',
        { existingUserId, newUserId }
      ))
      
      if (existingUserGender === 'male') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:FATHER_OF]->(newUser)',
          { existingUserId, newUserId }
        ))
      }else if (existingUserGender === 'female') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:MOTHER_OF]->(newUser)',
          { existingUserId, newUserId }
        ))
      }
      return queries
    }
    case 'parent':{
      const queries = []
      if (existingParentId) {
        console.log('Existing parent', existingParentId)
        queries.push(session.run(
          'MATCH (existingParent:Person { id: $existingParentId }), (newUser:Person {id: $newUserId}) WHERE existingParent <> newUser MERGE (existingParent)<-[:SPOUSE_OF]-(newUser) MERGE (existingParent)-[:SPOUSE_OF]->(newUser)',
          { existingParentId, newUserId }
        ))
      }
      queries.push(session.run(
        'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:PARENT_OF]-(newUser)',
        { existingUserId, newUserId }
      ))
      if (newUserGender === 'male') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:FATHER_OF]-(newUser)',
          { existingUserId, newUserId }
        ))
      } else if (newUserGender === 'female') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:MOTHER_OF]-(newUser)',
          { existingUserId, newUserId }
        ))
      }
      queries.push(session.run(
        'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:CHILD_OF]->(newUser)',
        { existingUserId, newUserId }
      ))
      if (existingUserGender === 'male') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:SON_OF]->(newUser)',
          { existingUserId, newUserId }
        ))
      } else if(existingUserGender === 'female') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:DAUGHTER_OF]->(newUser)',
          { existingUserId, newUserId }
        ))
      }
      return queries
    }
    case 'sibling': {
      const queries = []
      const parentData = await session.run(
        'MATCH (p:Person {id: $existingUserId})<-[:PARENT_OF]-(parent:Person) return parent',
        { existingUserId }
      )
      const parents = parentData.records.map(record => record.get('parent').properties);
      const father = parents.find(parent => parent.gender === 'male')
      const mother = parents.find(parent => parent.gender === 'female')
        const fatherId = father.id
        const motherId = mother.id
      queries.push(session.run(
        'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:SIBLING_OF]->(newUser) MERGE (existingUser)<-[:SIBLING_OF]-(newUser)',
        { existingUserId, newUserId }
      ))

      queries.push(session.run(
        'MATCH (existingUser:Person { id: $fatherId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:PARENT_OF]->(newUser)',
        { fatherId, newUserId }
      ))
      queries.push(session.run(
        'MATCH (existingUser:Person { id: $motherId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:PARENT_OF]->(newUser)',
        { motherId, newUserId }
      ))
      queries.push(session.run(
        'MATCH (existingUser:Person { id: $fatherId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:CHILD_OF]-(newUser)',
        { fatherId, newUserId }
      ))
      queries.push(session.run(
        'MATCH (existingUser:Person { id: $motherId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:CHILD_OF]-(newUser)',
        { motherId, newUserId }
      ))
      queries.push(session.run(
        'MATCH (existingUser:Person { id: $fatherId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:FATHER_OF]->(newUser)',
        { fatherId, newUserId }
      ))
      queries.push(session.run(
        'MATCH (existingUser:Person { id: $motherId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:MOTHER_OF]->(newUser)',
        { motherId, newUserId }
      ))
      
      if (newUserGender === 'male') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:BROTHER_OF]-(newUser)',
          { existingUserId, newUserId }
        ))
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $fatherId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:SON_OF]->(newUser)',
          { fatherId, newUserId }
        ))
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $motherId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:SON_OF]->(newUser)',
          { motherId, newUserId }
        ))
      } else if (newUserGender === 'female') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:SISTER_OF]-(newUser)',
          { existingUserId, newUserId }
        ))
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $fatherId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:DAUGHTER_OF]-(newUser)',
          { fatherId, newUserId }
        ))
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $motherId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:DAUGHTER_OF]-(newUser)',
          { motherId, newUserId }
        ))
      }
      if (existingUserGender === 'male') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:BROTHER_OF]->(newUser)',
          { existingUserId, newUserId }
        ))
      } else if (existingUserGender === 'female') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:SISTER_OF]->(newUser)',
          { existingUserId, newUserId }
        ))
      }
      return queries
    }
    case 'spouse': {
      const queries = []
      queries.push(session.run(
        'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:SPOUSE_OF]->(newUser)',
        { existingUserId, newUserId }
      ))
      if (newUserGender === 'male') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:WIFE_OF]-(newUser)',
          { existingUserId, newUserId }
        ))
      } else if (newUserGender === 'female') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)<-[:HUSBAND_OF]-(newUser)',
          { existingUserId, newUserId }
        ))
      }
      if (existingUserGender === 'male') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:HUSBAND_OF]->(newUser)',
          { existingUserId, newUserId }
        ))
      } else if (existingUserGender === 'female') {
        queries.push(session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser:Person {id: $newUserId}) WHERE existingUser <> newUser MERGE (existingUser)-[:WIFE_OF]->(newUser)',
          { existingUserId, newUserId }
        ))
      }
      return queries
    }
      
  }
}

router.post('/house-admin', upload.single('file'), async(req, res) => {
  console.log("add house admin")
  if (req.body) {
    const { firstName, lastName, email, phoneNumber, gender, dob, occupation='', occupationLocation='', occupationLocationLatLong='' } = req.body;
    const file = req.file;
    const session = driver.session()
    try {
      if (firstName && lastName && email && phoneNumber && gender && dob) {
        if (file) {
          const {img, thumb, imgRelPath, thumbRelPath} = getFileName(file, personImagePath)
          const thumbImage = await createThumbnail(file.buffer, 100)
          await Promise.all([saveFileToDisk(file.buffer, img), saveFileToDisk(thumbImage, thumb)])
          const result = await session.run(
            'CREATE (u:Person { id: randomUUID(), firstName: $firstName, image: $imgRelPath, thumb: $thumbRelPath, lastName: $lastName, email: $email, phoneNumber: $phoneNumber, gender: $gender, dob: $dob, role: "house-admin", isApproved: true, isAlive: true, occupation: $occupation, occupationLocation: $occupationLocation, occupationLocationLatLong: $occupationLocationLatLong }) RETURN u',
            { firstName, lastName, email, phoneNumber, gender, dob, imgRelPath, thumbRelPath, occupation, occupationLocation, occupationLocationLatLong }
          );
        } else {
          const result = await session.run(
            'CREATE (u:Person { id: randomUUID(), firstName: $firstName, lastName: $lastName, email: $email, phoneNumber: $phoneNumber, gender: $gender, dob: $dob, role: "house-admin", isApproved: true, isAlive: true, occupation: $occupation, occupationLocation:$occupationLocation, occupationLocationLatLong: $occupationLocationLatLong  }) RETURN u',
            { firstName, lastName, email, phoneNumber, gender, dob, occupation, occupationLocation, occupationLocationLatLong }
          );
        }
        res.status(200).send()
      } else {
        res.status(400).send()
      }
    } catch (e) {
      console.log(e)
      res.status(500).send()
    } finally {
      session.close()
    }
  } else {
    res.status(400).send()
  }
})

router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  if (username && password) {
    const session = driver.session()
    try {
      const result = await session.run(
        `MATCH (u:Person)
        WHERE u.email = $input OR u.phoneNumber = $input
        OPTIONAL MATCH (u)-[:LIVES_IN]->(h:House)
        RETURN u, h`,
        {input: username}
      );
      const user = result.records[0]?.get('u');
      const house = result.records[0]?.get('h');
      console.log(house)
      if (user) {
        if (user.properties.password) {
          const isPasswordValid = await bcrypt.compare(password, user.properties.password);
          if (!isPasswordValid) return res.status(400).json({ message: 'Invalid credentials' });
          let jwt_properties;
          if (house?.properties) {
            jwt_properties = {
              id: user.properties.id,
              username: username,
              role: user.properties.role,
              gender: user.properties.gender,
              house: house.properties.id
            }
          } else {
            jwt_properties = {
              id: user.properties.id,
              username: username,
              role: user.properties.role,
              gender: user.properties.gender,
            }
          }
          const token = jwt.sign(jwt_properties, JWT_SECRET, {
            expiresIn: JWT_EXPIRES_IN,
          });
        
          res.json({ token: token });
        } else {
          res.status(405).send()
        }
      } else {
        res.status(404).send()
      }
    } catch (e) {
      console.log(e)
      res.status(500).send()
    } finally {
      session.close()
    }
  } else {
    res.status(400).send()
  }

});

router.post('/enable-reset', async (req, res)=> {
  const {username} = req.body;
  if (username) {
    const session = driver.session()
    try {
      const result = await session.run(
        `MATCH (u:Person)
        WHERE u.email = $input OR u.phoneNumber = $input
        SET u.canSetPassword=true`,
        {input: username}
      );
      res.status(200).send()
    } catch (e) {
      res.status(500).send()
    } finally {
      session.close()
    }
  } else {
    res.status(400).send()
  }
})

router.post('/set-password', async (req, res) => {
  const { username, password } = req.body
    if (username && password) {
      const session = driver.session()
      try {
    const result = await session.run(
      `MATCH (u:Person)
      WHERE u.email = $input OR u.phoneNumber = $input
      RETURN u`,
      {input: username}
    );
    const user = result.records[0]?.get('u');
    if (user) {
      if(user.properties.canSetPassword) {
        const hashedPassword = await bcrypt.hash(password, 10);
        const result = await session.run(
          `
          MATCH (u:Person)
          WHERE u.email = $input OR u.phoneNumber = $input
          SET u.password = $hashedPassword, u.canSetPassword = false
          RETURN u
          `,
          {
            input: username,
            hashedPassword: hashedPassword,
          }
        );
        const updatedUser = result.records[0]?.get('u');

        if (updatedUser) {
          res.json({ message: 'Password updated successfully' });
        } else {
          res.status(404).json({ message: 'User not found' });
        }
      } else {
        res.status(405).send()
      }
    } else {
      res.status(404).send()
    }
  } catch (e) {
    res.status(500).send()
  } finally {
    session.close()
  }
  } else {
    res.status(400).send()
  }
  
});

router.post('/house', authenticateToken,  upload.single('file'), async(req, res) => {
  if (req.user.role === "house-admin" || req.user.role === "admin") {
    const file = req.file;
    if (req.body && req.file) {
        const { address, latLong } = req.body
        if (address && latLong) {
          const session = driver.session()
          try {
            const {img, thumb, imgRelPath, thumbRelPath} = getFileName(file, houseImagePath)
            const thumbImage = await createThumbnail(file.buffer, 100)
            await Promise.all([saveFileToDisk(file.buffer, img), saveFileToDisk(thumbImage, thumb)])
            const uuid = uuidv4();
            const result = await session.run(
              'CREATE (h:House { id: $uuid, latLong: $latLong, image : $imgRelPath, thumb: $thumbRelPath, address: $address }) RETURN h',
              {latLong, imgRelPath, thumbRelPath, address, uuid }
            );
            const newHouse = result.records[0].get('h');
            if (req.user.role === "house-admin") {
              await session.run(
                'MATCH (p:Person {id: $userId}), (h:House {id: $uuid}) MERGE (p)-[:LIVES_IN]->(h)',
                {userId: req.user.id,  uuid: uuid}
              );
            }
            res.status(200).send()
          } catch (e) {
            res.status(500).send()
          } finally {
            session.close()
          }
        } else {
          res.status(400).send()
        }
    } else {
      res.status(400).send()
    }
  } else {
    return res.status(403).send()
  }
});

router.put('/house/:id', authenticateToken,  upload.single('file'), async(req, res) => {
  if (req.user.role === "house-admin" || req.user.role === "admin") {
    const file = req.file;
    const { id } = req.params;
    const { address, latLong } = req.body
    if (id) {
      if (address || latLong || file) {
        const session = driver.session()
        try {
          const houseExists = await doesHouseExists(id, session)

          if (houseExists) {
            let updateQuery = 'MATCH (h:House {id: $id}) ';
            const params = { id };

            if (file) {
              const {img, thumb, imgRelPath, thumbRelPath} = getFileName(file, houseImagePath)
              const thumbImage = await createThumbnail(file.buffer, 100)
              await Promise.all([saveFileToDisk(file.buffer, img), saveFileToDisk(thumbImage, thumb)])
              updateQuery += 'SET h.image = $image SET h.thumb=$thumb';
              params['image'] = imgRelPath
              params['thumb'] = thumbRelPath
            }

            if (address) {
              updateQuery +=  'SET h.address = $address';
              params['address'] = address
            }

            if (latLong) {
              updateQuery += ' SET h.latLong = $latLong';
              params['latLong'] = latLong
            }
            updateQuery += ' RETURN h';
            console.log(updateQuery)
            const result = await session.run(updateQuery, params);
            const updatedNode = result.records[0].get('h');
            res.status(200).send()
          } else {
            res.status(404).send()
          }
        } catch (e) {
          console.log(e)
          res.status(500).send()
        } finally {
          session.close()
        }
      } else {
        res.status(400).send()
      }
    } else {
      res.status(400).send()
    }
  } else {
    return res.status(403).send()
  }
});

router.post('/person', authenticateToken, upload.single('file'), async(req, res) => {
  const file = req.file;
  if (req.body) {
    const { firstName, lastName, email, phoneNumber, relationType, gender, dob, isAlive = 'true', livesIn } = req.body;
    const livesInHouse = livesIn === "true" ? true : false
    const existingUserId = req.user.id
    const houseId = req.user.house
    const existingUserGender = req.user.gender
    console.log(firstName, gender, existingUserId, relationType)
    if (firstName && gender && existingUserId && relationType) {
      const session = driver.session()
      let result
      try {
        if (file) {
          const {img, thumb, imgRelPath='', thumbRelPath=''} = getFileName(file, personImagePath)
          const thumbImage = await createThumbnail(file.buffer, 100)
          await Promise.all([saveFileToDisk(file.buffer, img), saveFileToDisk(thumbImage, thumb)])
          result = await session.run(
            'CREATE (u:Person { id: randomUUID(), firstName: $firstName, lastName: $lastName, email: $email, image: $imgRelPath, thumb: $thumbRelPath, phoneNumber: $phoneNumber, gender: $gender, dob: $dob, isApproved: false, isAlive: $isAlive }) RETURN u',
            { firstName, lastName, email, phoneNumber, gender, dob, isAlive: isAlive === 'true' ? true : false, imgRelPath, thumbRelPath }
          );
        } else {
          result = await session.run(
            'CREATE (u:Person { id: randomUUID(), firstName: $firstName, lastName: $lastName, email: $email, phoneNumber: $phoneNumber, gender: $gender, dob: $dob, isApproved: false, isAlive: $isAlive }) RETURN u',
            { firstName, lastName, email, phoneNumber, gender, dob, isAlive: isAlive === 'true' ? true : false}
          );
        }
        
        const newUser = result.records[0].get('u');
        console.log(newUser)
        if (existingUserId && relationType) {
          let existingParentId,
              existingParents = []; 
          //Check if a parent already exists
          if (relationType === 'parent') {
            const res = await session.run('MATCH (p:Person {id: $childId})<-[:PARENT_OF]-(parent:Person) RETURN parent', {childId: existingUserId})
            existingParents = res.records.map(
              rec => rec.get("parent").properties
            );
          }
          if (existingParents.length === 1) {
            existingParentId = existingParents[0].id
          }
          const tx = session.beginTransaction();
          const relations = await getRelations(relationType, gender, existingUserGender, existingUserId, tx, newUser.properties.id, existingParentId)
          // Create a relationship with the existing user
          
          for (rel of relations) {
            await rel
          }
          await tx.commit();
          //await session.run('MATCH (existingUser:Person { id: $existingUserId }), (newUser) CREATE (existingUser)-[:RELATION { type: $relation }]->(newUser)')
          
        }
        const newId = newUser.properties.id;
        if (houseId && isAlive && livesInHouse) {
          await session.run(
            'MATCH (house:House { id: $houseId }) MATCH (person:Person {id: $newId}) MERGE (house)<-[:LIVES_IN]-(person)',
            { houseId, newId }
          );
        }
        return res.json({ message: 'Hello from the REST API!' });
      } catch (e) {
        console.log(e)
        res.status(500).send()
      } finally {
        session.close()
      }
    } else{
      return res.status(400).send()
    }
  } else {
    return res.status(400).send()
  }
  
});

router.put('/person/:id', authenticateToken, upload.single('file'), async(req, res) => {
  const { id } = req.params;
  if (req.body && id) {
    const file = req.file;
    const { firstName, lastName, email, phoneNumber, gender, dob, isAlive, dod, occupation, occupationLocation, occupationLocationLatLong } = req.body;
    const houseId = req.user.house

    if (firstName || lastName || gender || email || dob || dod || isAlive || file || phoneNumber || occupation || occupationLocation || occupationLocationLatLong ) {
      const session = driver.session()
      const userRow = await session.run('MATCH(u: Person{id: $id}) RETURN u', {id: id})
      const user = userRow.records[0].get('u');
      if (!user) {
        return res.status(404).send()
      }
      try {
        let dataToUpdate = {};
        if (firstName) {
          dataToUpdate.firstName = firstName
        }
        if (lastName) {
          dataToUpdate.firstName = lastName
        }
        if (gender) {
          dataToUpdate.gender = gender
        }
        if (email) {
          dataToUpdate.email = email
        }
        if (dob) {
          dataToUpdate.dob = dob
        }
        if (dod) {
          dataToUpdate.dod = dod
        }
        if (isAlive) {
          dataToUpdate.isAlive = isAlive === "true" ? true : false
        }
        if (phoneNumber) {
          dataToUpdate.phoneNumber = phoneNumber
        }
        if (occupation) {
          dataToUpdate.occupation = occupation
        }
        if (occupationLocation) {
          dataToUpdate.occupationLocation = occupationLocation
        }
        if (occupationLocationLatLong) {
          dataToUpdate.occupationLocationLatLong = occupationLocationLatLong
        }
        if (file) {
          const {img, thumb, imgRelPath='', thumbRelPath=''} = getFileName(file, personImagePath)
          const thumbImage = await createThumbnail(file.buffer, 100)
          if (user.image && user.thumb) {
            await Promise.all([deleteFileIfExists(path.join(__dirname,'..', 'public', user.image)), deleteFileIfExists(path.join(__dirname,'..', 'public', user.thumb))])
          }
          await Promise.all([saveFileToDisk(file.buffer, img), saveFileToDisk(thumbImage, thumb)])
          dataToUpdate.image = imgRelPath
          dataToUpdate.thumb = thumbRelPath
        }
        
        const query = buildUpdateQuery(id, dataToUpdate);
        console.log(query, dataToUpdate)
        const params = {id: id, ...dataToUpdate}

        const updateUser = await session.run(query, params)

        console.log(updateUser)

        return res.json({ message: 'update success' });
      } catch (e) {
        console.log(e)
        res.status(500).send()
      } finally {
        session.close()
      }
    } else{
      return res.status(400).send()
    }
  } else {
    return res.status(400).send()
  }
  
});


module.exports = router;
