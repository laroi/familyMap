const express = require('express');
const { graphqlHTTP } = require('express-graphql');
const { buildSchema } = require('graphql');
const { driver } = require('../db');
const { CustomError } = require('../utils/errors');
const fs = require('fs');
const util = require('util');
const path = require('path');
const writeFile = util.promisify(fs.writeFile);
const { v4: uuidv4 } = require('uuid');
const { createThumbnail, deleteFile } = require('../utils/util')
const routes = require('./routes.js'); // Import the REST routes

const getBaseRelation = (relationType) => {
  switch(relationType) {
    case 'child' : 
      return 'CHILD_OF'
    case 'parent':
      return 'PARENT_OF'
    case 'sibling':
      return 'SIBLING_OF'
    case 'spouse':
      return 'SPOUSE_OF'
  }
}

const app = express();
app.use(express.static(path.join(__dirname,'..', '/public')))
app.use(express.json());
const schema = buildSchema(`
  type Person {
    id: ID!
    firstName: String!
    lastName: String!
    occupation: String
    occupationLocation: String
    phoneNumber: String
    gender: String!
    dob: String!
    dod: String!
    email: String!
    image: String
    thumb: String
    isAlive: Boolean
  }
  type Image {
    url: String,
    thumb: String,
  }
  type House {
    id: ID!
    latLong: String,
    image: String!,
    thumb: String!,
    address: String,
  }
  type Relationship {
    type: String
    startNode: Person
    endNode: Person
  }
  type RelationshipResult {
    startNode: Person
    endNode: Person
    relationships: Relationship
  }
  type HouseWithResidents {
    house: House
    residents: [Person]
  }
  type Relations {
    children:[Person],
    parents: [Person],
    spouse: [Person],
    siblings: [Person],
    self: Person
  }
  input HouseInput {
    id: ID!
    latLong: String!
    inputImage: String!
    address: String!
  }
  input UserInput {
    firstName: String!
    lastName: String!
    email: String!
    phoneNumber: String
    existingUserId: ID! 
    relationType: String!
    image: String,
    gender: String!
    dob: String!
    houseId: String,
    isAlive: Boolean
  }
  type Query {
    getAllUsers: [Person],
    getAllHouses: [House],
    getDetailsOfHouse(id: ID!): HouseWithResidents,
    getUserWithRelations(id: ID!): Relations,
    houseById(id: ID!): House
    personById(id: ID!): Person
    findAllRelationsBetweenPersons(personAId: ID!, personBId: ID!): [RelationshipResult]
  }
  type Mutation {
    register(input: UserInput!): Person,
    registerHouse(input: HouseInput!): House,
    deletePersonById(id: ID!): Boolean!
    deleteHouseById(id: ID!): Boolean!
    relatePersonToHouse(personId: ID!, houseId: ID!): Boolean!
  }
`);

const root = {
  /*getUser: async ({ id }) => {
    const result = await session.run('MATCH (u:User) WHERE u.id = $id RETURN u', { id });
    const user = result.records[0].get('u').properties;
    return user;
  },
  createUser: async ({ name, email }) => {
    const result = await session.run('CREATE (u:User { name: $name, email: $email }) RETURN u', { name, email });
    const user = result.records[0].get('u').properties;
    return user;
  },*/
  getAllUsers: async () => {
    const session = driver.session()
    const result = await session.run('MATCH (u:Person) RETURN u');
    const users = result.records.map(record => {
        const personProperties = record.get('u').properties;
        // Ensure non-nullable fields have valid values
        const person = {
          id: personProperties.id || '',
          firstName: personProperties.firstName || '',
          lastName: personProperties.lastName || '',
          email: personProperties.email || '',
          // Other fields...
        };
        return person;
    });
    await session.close();
    return users || [];
  },
  getAllHouses: async () => {
    const session = driver.session()
    const result = await session.run('MATCH (h:House) RETURN h');
    const users = result.records.map(record => {
        const personProperties = record.get('h').properties;
        // Ensure non-nullable fields have valid values
        const house = {
          id: personProperties.id || '',
          image: personProperties.image || '',
          thumb: personProperties.thumb || '',
          address: personProperties.address || '',
          latLong: personProperties.latLong || '',
          // Other fields...
        };
        return house;
    });
    await session.close();
    return users || [];
  },
  register: async ({ input }) => {
    const session = driver.session()
    const { firstName, lastName, email, phoneNumber, existingUserId, relationType, image, gender, dob, houseId, isAlive } = input;
    if (firstName && email && phoneNumber && existingUserId && relationType && gender) {
      if (image) {
        const imageData = Buffer.from(image, 'base64');
        const imgRelPath = `public/images/person/${uuid}.jpg`
        const imagePath = path.join(__dirname, '..', imgRelPath);
        const thumbRelPath = `public/images/person/thumb/${uuid}.jpg`;
        const thumbPath = path.join(__dirname, '..', thumbRelPath);
        const thumbData = await createThumbnail(imageData, 100, 100)
      }

      const result = await session.run(
        'CREATE (u:Person { id: randomUUID(), firstName: $firstName, lastName: $lastName, email: $email, phoneNumber: $phoneNumber, gender: $gender, dob: $dob, isApproved: false, isAlive: $isAlive }) RETURN u',
        { firstName, lastName, email, phoneNumber, gender, dob, isAlive: isAlive === undefined ? true : isAlive }
      );
      const newUser = result.records[0].get('u');
      console.log(newUser)
      if (existingUserId && relationType) {
        const relation = getBaseRelation(relationType)
        // Create a relationship with the existing user
        
        //await session.run('MATCH (existingUser:Person { id: $existingUserId }), (newUser) CREATE (existingUser)-[:RELATION { type: $relation }]->(newUser)')
        await session.run(
          'MATCH (existingUser:Person { id: $existingUserId }), (newUser) WHERE existingUser <> newUser CREATE (existingUser)<-[:RELATION { type: $relation }]-(newUser)',
          { existingUserId, relation }
        );
      }
      if (houseId) {
        await session.run(
          'MATCH (house:House { id: $houseId }), (newUser)  CREATE (house)<-[:RELATION { type: LIVES_IN }]-(newUser)',
          { houseId }
        );
      }
      return newUser.properties;
      await session.close();
    } else {
      throw new CustomError('Missing required parameters: firstName, lastName, email', 400);
      await session.close();
    }
  },
  registerHouse: async ({ input }) => {
    const { latLong, inputImage, address } = input;
    const session = driver.session()
    if (latLong && inputImage && address) {
      const uuid = uuidv4();
      const imageData = Buffer.from(inputImage, 'base64');
      const imgRelPath = `public/images/house/${uuid}.jpg`
      const imagePath = path.join(__dirname, '..', imgRelPath);
      const thumbRelPath = `public/images/house/thumb/${uuid}.jpg`;
      const thumbPath = path.join(__dirname, '..', thumbRelPath);
      const thumbData = await createThumbnail(imageData, 100, 100)
      try {
      await Promise.all([writeFile(imagePath, imageData), writeFile(thumbPath, thumbData)]);
      const result = await session.run(
        'CREATE (h:House { id: $uuid, latLong: $latLong, image : $imgRelPath, thumb: $thumbRelPath, address: $address }) RETURN h',
        {latLong, imgRelPath, thumbRelPath, address, uuid }
      );
      const newHouse = result.records[0].get('h');
      console.log(newHouse);
      return newHouse.properties;
      await session.close();
      } catch (e) {
        console.log(e)
        await session.close();
        throw e;
      }
    } else {
      await session.close();
      throw new CustomError('Missing required parameters: id, latLong, image, address', 400);
    }
  },
  deletePersonById: async ({ id }) => {
    const session = driver.session()
    try {
      console.log(id)
      const result = await session.run(
        `MATCH (p: Person{id: $id}) DETACH DELETE p RETURN COUNT(p) AS deletedCount`,
        { id }
      );
      return result.records[0].get('deletedCount').toNumber()
    } catch (e) {
      throw e
    } finally {
      await session.close();
    }
  },
  deleteHouseById: async ({id}) => {
    const session = driver.session()
    try {
      const getResult = await session.run(
        `MATCH (h: House{id: $id}) RETURN h `,
        { id }
      );
      const result = await session.run(
        `MATCH (h: House{id: $id}) delete h RETURN COUNT(h) AS deletedCount`,
        { id }
      );
      const house = getResult.records[0].get('h')
      Promise.all([deleteFile(path.join(__dirname, '..', 'public', house.properties.thumb)),deleteFile(path.join(__dirname, '..', 'public', house.properties.image))])
      return result.records[0].get('deletedCount').toNumber()
    } catch (e) {
      throw e
    } finally {
      await session.close();
    }
  },
  relatePersonToHouse: async ({houseId, personId}) => {
    const session = driver.session()
    try {
      const query = `
                    MATCH (p:Person{id: $personId}), (h:House{id: $houseId})
                    MERGE (p)-[r:LIVES_IN]->(h)
                    RETURN count(r) > 0 AS relationshipCreated
                `;
      const result = await session.run(query, {
        personId: personId,
        houseId: houseId,
      });
      return result.records[0].get('relationshipCreated');
    }
   catch (e) {
     console.log(e)
    throw e
  } finally {
    await session.close();
  }
  },
  getDetailsOfHouse: async ({id}) => {
    const session = driver.session();
      try {
        const result = await session.run(
          `
          MATCH (h:House {id: $id})
          OPTIONAL MATCH (p:Person)-[:LIVES_IN]->(h)
          RETURN h AS house, collect(p) AS residents
          `,
          { id }
        );

        const [record] = result.records;
        const house = record.get('house').properties;
        const residents = record.get('residents').map(person => person.properties);
        return {
          house,
          residents,
        };
      } finally {
        await session.close();
      }
  },
  getUserWithRelations : async ({id}) => {
    const session = driver.session();
    try {
      const result = await session.run(
        `MATCH (p:Person {id: $id})<-[r]-(related:Person)
        RETURN related, type(r) AS relationType
        UNION
        MATCH (p:Person {id: $id})
        RETURN p AS related, 'SELF' AS relationType
         `,
        { id }
      );
        
      const relationships = result.records.map(record => ({
        relatedPerson: record.get('related').properties,
        type: record.get('relationType'),
      }));
      const response = {
        children: [],
        parents: [],
        siblings: [],
        spouse: [],
        self: undefined
      }
      relationships.forEach(rel => {
        
        if (rel.type === 'CHILD_OF') {
          response.children.push(rel.relatedPerson)
        } else if (rel.type === 'PARENT_OF') {
          response.parents.push(rel.relatedPerson)
        } else if (rel.type === 'SIBLING_OF') {
          response.siblings.push(rel.relatedPerson)
        } else if (rel.type === 'SPOUSE_OF') {
          response.spouse.push(rel.relatedPerson)
        } else if (rel.type === 'SELF') {
          response.self = rel.relatedPerson
        }
      })
      return response
    } finally {
      await session.close();
    }
  },
  houseById : async ({id}) => {
    const session = driver.session();
    try {
      const result = await session.run(
          `MATCH (h:House {id: $id})
           RETURN h`,
          { id }
      );

      const houseNode = result.records[0]?.get('h');
      if (!houseNode) return null;
      return {
        id: houseNode.properties.id,
        address: houseNode.properties.address,
        latLong: houseNode.properties.latLong,
        thumb: houseNode.properties.thumb,
        image:houseNode.properties.image,
      };
    } catch (e) {
      throw e
    } finally {
      await session.close();
    }
  },
  personById : async ({id}) => {
    const session = driver.session();
    try {
      const result = await session.run(
          `MATCH (p:Person {id: $id})
           RETURN p`,
          { id }
      );

      const personNode = result.records[0]?.get('p');
      if (!personNode) return null;
      console.log(personNode.properties)
      return {
        id: personNode.properties.id,
        firstName: personNode.properties.firstName,
        lastName: personNode.properties.lastName,
        phoneNumber: personNode.properties.phoneNumber,
        email:personNode.properties.email,
        image: personNode.properties.image,
        thumb: personNode.properties.thumb,
        gender: personNode.properties.gender,
        dob: personNode.properties.dob,
        dod: personNode.properties?.dod ?? "",
        isAlive: personNode.properties?.isAlive,
        occupation: personNode.properties?.occupation,
        occupationLocation:personNode.properties?.occupationLocation,
        occupationLatLong: personNode.properties?.occupationLatLong,
      };
    } catch (e) {
      throw e
    } finally {
      await session.close();
    }
  },
  findAllRelationsBetweenPersons: async ({ personAId, personBId }) => {
    console.log(personAId, personBId)
    const session = driver.session();
    const query = `
    MATCH (a:Person {id: $personAId})-[r]->(b:Person {id: $personBId})
            RETURN a AS startNode, b AS endNode, r AS relationship
      `;
      try {
        const result = await session.run(query, { personAId, personBId });

       const res = result.records.map(record => ({
        startNode: record.get('startNode').properties,
        endNode: record.get('endNode').properties,
        relationships: {
          type: record.get('relationship').type,
          startNode: record.get('startNode').properties,
          endNode: record.get('endNode').properties,
        },
      }));
      console.log(res)
        return res
      } finally {
        await session.close();
      }
  }
};


// TEST QUERY BLOCK
/*(function () {
         const session = driver.session();
      session.run(
        'MATCH (p:Person {id: $childId})<-[:PARENT_OF]-(parent:Person) RETURN parent', {childId: "fc620398-feff-403a-ab05-d7b2d796b679"}
      ).then(parentData => {
        
        const parents = parentData.records.map(record => record.get('parent').properties);
        console.log(parents)
      })
      
})()*/

app.use('/api', routes);
app.use('/graphql', graphqlHTTP({
  schema,
  rootValue: root,
  graphiql: true,
}));

app.use((err, req, res, next) => {
  if (err instanceof CustomError) {
    // Handle custom errors with specified status code
    return res.status(err.statusCode).json({ error: err.message });
  } else {
    console.log(err)
    // Handle other errors with a generic 500 status code
    return res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = app;